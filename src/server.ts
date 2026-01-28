// src/server.ts - עם שילוב Categories, Posts, Comments

import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import { Router, Request, Response } from 'express';
import { Pool } from 'pg';
import {
  logger,
  errorHandler,
  catchAsync,
  validate,
  requireAuth,
  requireAdmin,
  requireSuperAdmin,
  sendSuccess,
  hashPassword,
  comparePassword,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  paginate,
  removeNullish,
  rateLimiters,
  AuthError,
  ConflictError,
  NotFoundError,
} from './utils/index';

import { getDatabaseLifecycle, setupDatabaseShutdownHandlers } from './config/database';
import schemas from './schemas';
import * as types from './types/index';

// ✅ Import app routes
import { createAppRoutes } from './app';

dotenv.config();
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(rateLimiters.api);

app.get('/health', (req, res) => res.json({ success: true, message: 'Server running' }));

// ==========================================
// Token helpers (same as before)
// ==========================================
async function storeRefreshToken(pool: Pool, userId: string, token: string): Promise<void> {
  await pool.query(
    'INSERT INTO refresh_tokens (user_id, token, expires_at) VALUES ($1, $2, NOW() + INTERVAL \'7 days\')',
    [userId, token]
  );
}

async function isRefreshTokenValid(pool: Pool, token: string): Promise<boolean> {
  const result = await pool.query(
    'SELECT 1 FROM refresh_tokens WHERE token = $1 AND expires_at > NOW() AND revoked_at IS NULL',
    [token]
  );
  return result.rowCount ? result.rowCount > 0 : false;
}

async function invalidateRefreshToken(pool: Pool, token: string): Promise<void> {
  await pool.query(
    'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token = $1',
    [token]
  );
}

async function invalidateAllUserTokens(pool: Pool, userId: string): Promise<void> {
  await pool.query(
    'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
    [userId]
  );
}

async function startServer() {
  try {
    const dbLifecycle = getDatabaseLifecycle();
    await dbLifecycle.initialize();
    logger.info('Database connected successfully');

    const pool = dbLifecycle.getPool();
    setupDatabaseShutdownHandlers(dbLifecycle);

    // ==========================================
    // Repository (Auth & Users only)
    // ==========================================
    class UserRepository {
      constructor(private pool: Pool) {}

      async createUser(data: { email: string; password: string; first_name?: string; last_name?: string }): Promise<any> {
        const { email, password, first_name, last_name } = data;
        const hashed = await hashPassword(password);
        const result = await this.pool.query(
          `INSERT INTO users (email, password, first_name, last_name, role)
           VALUES ($1, $2, $3, $4, 'USER')
           RETURNING id, email, first_name AS "firstName", last_name AS "lastName", role, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [email, hashed, first_name || null, last_name || null]
        );
        return result.rows[0];
      }

      async findUserByEmail(email: string): Promise<any | null> {
        const result = await this.pool.query(
          'SELECT * FROM users WHERE email = $1 AND deleted_at IS NULL',
          [email]
        );
        return result.rows[0] || null;
      }

      async findUserById(id: string, withStats = false): Promise<any | null> {
        if (withStats) {
          const result = await this.pool.query('SELECT * FROM user_stats WHERE id = $1', [id]);
          return result.rows[0] || null;
        }
        const result = await this.pool.query(
          `SELECT id, email, first_name AS "firstName", last_name AS "lastName", role, password,
                  created_at AS "createdAt", updated_at AS "updatedAt"
           FROM users WHERE id = $1 AND deleted_at IS NULL`,
          [id]
        );
        return result.rows[0] || null;
      }

      async updateUserProfile(id: string, data: Partial<types.UpdateProfileRequest>): Promise<any> {
        const cleanData = removeNullish(data);
        if (Object.keys(cleanData).length === 0) return await this.findUserById(id);

        const keys = Object.keys(cleanData);
        const values = Object.values(cleanData);
        const setClause = keys.map((k, i) => {
          if (k === 'firstName') return 'first_name = $' + (i + 1);
          if (k === 'lastName') return 'last_name = $' + (i + 1);
          return `${k} = $${i + 1}`;
        }).join(', ');

        const result = await this.pool.query(
          `UPDATE users SET ${setClause} WHERE id = $${keys.length + 1}
           RETURNING id, email, first_name AS "firstName", last_name AS "lastName", role, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [...values, id]
        );
        if (!result.rows[0]) throw new NotFoundError('User');
        return result.rows[0];
      }

      async changePassword(id: string, newPassword: string): Promise<void> {
        const hashed = await hashPassword(newPassword);
        await this.pool.query('UPDATE users SET password = $1 WHERE id = $2', [hashed, id]);
      }

      async softDeleteUser(id: string): Promise<void> {
        await this.pool.query('UPDATE users SET deleted_at = NOW() WHERE id = $1', [id]);
      }

      async getUsersList(queryParams: types.GetUsersQuery): Promise<{ users: types.UserListItem[]; total: number }> {
        const { page = 1, limit = 20, search, role, sortBy = 'createdAt', order = 'desc' } = queryParams;
        const offset = (page - 1) * limit;

        let whereConditions: string[] = [];
        const params: any[] = [];
        let paramCount = 1;

        if (search) {
          whereConditions.push(`(email ILIKE $${paramCount} OR "firstName" ILIKE $${paramCount + 1} OR "lastName" ILIKE $${paramCount + 2})`);
          const pattern = `%${search}%`;
          params.push(pattern, pattern, pattern);
          paramCount += 3;
        }
        if (role) {
          whereConditions.push(`"effectiveRole" = $${paramCount}`);
          params.push(role);
          paramCount++;
        }

        const whereClause = whereConditions.length > 0 ? 'WHERE ' + whereConditions.join(' AND ') : '';
        const sortField = sortBy === 'postsCount' ? 'posts_count' : sortBy === 'email' ? 'email' : '"createdAt"';
        const sortOrder = order.toUpperCase();

        const countResult = await this.pool.query(`SELECT COUNT(*) AS total FROM user_stats ${whereClause}`, params);
        const total = parseInt(countResult.rows[0]?.total ?? '0');

        const usersResult = await this.pool.query(
          `SELECT * FROM user_stats ${whereClause} ORDER BY ${sortField} ${sortOrder} LIMIT $${paramCount} OFFSET $${paramCount + 1}`,
          [...params, limit, offset]
        );

        return { users: usersResult.rows, total };
      }

      async hardDeleteUser(id: string): Promise<void> {
        await this.pool.query('DELETE FROM users WHERE id = $1', [id]);
      }

      async getUserPosts(id: string, queryParams: types.GetPostsQuery): Promise<{ posts: types.PostListItem[]; total: number }> {
        const { page = 1, limit = 10, sortBy = 'createdAt', order = 'desc' } = queryParams;
        const offset = (page - 1) * limit;

        const sortField = sortBy === 'likes' ? 'like_count' : sortBy === 'comments' ? 'comment_count' : 'created_at';
        const sortOrder = order.toUpperCase();

        const countResult = await this.pool.query(
          'SELECT COUNT(*) AS total FROM posts_with_details WHERE author_id = $1 AND deleted_at IS NULL',
          [id]
        );
        const total = parseInt(countResult.rows[0]?.total ?? '0');

        const postsResult = await this.pool.query(
          `SELECT * FROM posts_with_details WHERE author_id = $1 AND deleted_at IS NULL
           ORDER BY ${sortField} ${sortOrder} LIMIT $2 OFFSET $3`,
          [id, limit, offset]
        );

        return { posts: postsResult.rows, total };
      }
    }

    class AdminRepository {
      constructor(private pool: Pool) {}

      async grantAdmin(userId: string, adminLevel: types.AdminLevel, grantedBy: string, notes?: string): Promise<any> {
        const existing = await this.pool.query('SELECT 1 FROM admins WHERE user_id = $1', [userId]);
        if (existing.rowCount && existing.rowCount > 0) {
          throw new ConflictError('User is already an admin');
        }

        const result = await this.pool.query(
          `INSERT INTO admins (user_id, admin_level, granted_by, notes)
           VALUES ($1, $2, $3, $4)
           RETURNING *`,
          [userId, adminLevel, grantedBy, notes || null]
        );
        return result.rows[0];
      }

      async revokeAdmin(userId: string): Promise<void> {
        const result = await this.pool.query('DELETE FROM admins WHERE user_id = $1', [userId]);
        if (!result.rowCount || result.rowCount === 0) {
          throw new NotFoundError('Admin record');
        }
      }

      async getAdminsList(): Promise<types.AdminListItem[]> {
        const result = await this.pool.query('SELECT * FROM admin_list ORDER BY "grantedAt" DESC');
        return result.rows;
      }
    }

    const userRepo = new UserRepository(pool);
    const adminRepo = new AdminRepository(pool);

    // ==========================================
    // Services (Auth & Users only)
    // ==========================================
    class AuthService {
      constructor(private pool: Pool, private userRepo: UserRepository) {}

      async register(data: types.RegisterRequest): Promise<types.AuthResponse> {
        const emailExists = await this.pool.query('SELECT 1 FROM users WHERE email = $1', [data.email]);
        if (emailExists.rowCount ?? 0 > 0) throw new ConflictError('User already exists');

        const user = await this.userRepo.createUser(data);
        const payload = { id: user.id, role: user.role };
        const token = signAccessToken(payload);
        const refreshToken = signRefreshToken(payload);
        await storeRefreshToken(this.pool, user.id, refreshToken);

        return { user: this.mapToResponse(user), token, refreshToken };
      }

      async login(data: types.LoginRequest): Promise<types.AuthResponse> {
        const user = await this.userRepo.findUserByEmail(data.email);
        if (!user || !(await comparePassword(data.password, user.password))) throw new AuthError('Invalid credentials');

        const payload = { id: user.id, role: user.role };
        const token = signAccessToken(payload);
        const refreshToken = signRefreshToken(payload);
        await storeRefreshToken(this.pool, user.id, refreshToken);

        return { user: this.mapToResponse(user), token, refreshToken };
      }

      async refresh({ refreshToken }: types.RefreshTokenRequest): Promise<types.RefreshResponse> {
        const valid = await isRefreshTokenValid(this.pool, refreshToken);
        if (!valid) throw new AuthError('Invalid refresh token');

        const decoded = verifyRefreshToken(refreshToken) as any;
        const payload = { id: decoded.id, role: decoded.role };
        const newToken = signAccessToken(payload);
        const newRefresh = signRefreshToken(payload);

        await invalidateRefreshToken(this.pool, refreshToken);
        await storeRefreshToken(this.pool, payload.id, newRefresh);

        return { token: newToken, refreshToken: newRefresh };
      }

      async getMe(userId: string): Promise<types.UserWithStats> {
        const user = await this.userRepo.findUserById(userId, true);
        if (!user) throw new NotFoundError('User');
        return user;
      }

      async updateProfile(userId: string, data: types.UpdateProfileRequest): Promise<types.UserResponse> {
        if (data.email) {
          const existsResult = await this.pool.query('SELECT 1 FROM users WHERE email = $1 AND id != $2', [data.email, userId]);
          if (existsResult.rowCount ?? 0 > 0) throw new ConflictError('Email already in use');
        }
        const updated = await this.userRepo.updateUserProfile(userId, data);
        return this.mapToResponse(updated);
      }

      async changePassword(userId: string, data: types.ChangePasswordRequest): Promise<void> {
        const user = await this.userRepo.findUserById(userId);
        if (!user || !(await comparePassword(data.oldPassword, user.password))) throw new AuthError('Invalid old password');
        await this.userRepo.changePassword(userId, data.newPassword);
        await invalidateAllUserTokens(this.pool, userId);
      }

      async softDelete(userId: string): Promise<void> {
        await this.userRepo.softDeleteUser(userId);
        await invalidateAllUserTokens(this.pool, userId);
      }

      private mapToResponse(user: any): types.UserResponse {
        return {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
          effectiveRole: user.effectiveRole || user.role,
          isAdmin: user.isAdmin || false,
          adminLevel: user.adminLevel,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        };
      }
    }

    class UserService {
      constructor(private pool: Pool, private userRepo: UserRepository) {}

      async getUsersList(queryParams: types.GetUsersQuery) {
        const { users, total } = await this.userRepo.getUsersList(queryParams);
        const pagination = paginate({ page: queryParams.page || 1, limit: queryParams.limit || 20, total });
        return { items: users, pagination };
      }

      async getUserById(id: string) {
        const user = await this.userRepo.findUserById(id, true);
        if (!user) throw new NotFoundError('User');
        return user;
      }

      async getUserPosts(id: string, queryParams: types.GetPostsQuery) {
        const { posts, total } = await this.userRepo.getUserPosts(id, queryParams);
        const pagination = paginate({ page: queryParams.page || 1, limit: queryParams.limit || 10, total });
        return { items: posts, pagination };
      }

      async hardDeleteUser(id: string) {
        await this.userRepo.hardDeleteUser(id);
        await invalidateAllUserTokens(this.pool, id);
      }
    }

    class AdminService {
      constructor(private pool: Pool, private adminRepo: AdminRepository, private userRepo: UserRepository) {}

      async grantAdmin(data: types.GrantAdminRequest, grantedBy: string) {
        const user = await this.userRepo.findUserById(data.userId);
        if (!user) throw new NotFoundError('User');

        await this.adminRepo.grantAdmin(data.userId, data.adminLevel, grantedBy, data.notes);

        logger.info('Admin granted', { userId: data.userId, level: data.adminLevel, grantedBy });

        return { message: 'Admin privileges granted successfully' };
      }

      async revokeAdmin(userId: string) {
        await this.adminRepo.revokeAdmin(userId);
        logger.info('Admin revoked', { userId });
        return { message: 'Admin privileges revoked successfully' };
      }

      async getAdminsList() {
        return await this.adminRepo.getAdminsList();
      }
    }

    const authService = new AuthService(pool, userRepo);
    const userService = new UserService(pool, userRepo);
    const adminService = new AdminService(pool, adminRepo, userRepo);

    // ==========================================
    // Controllers (Auth & Users only)
    // ==========================================
    const authController = {
      register: catchAsync(async (req: Request, res: Response) => {
        const response = await authService.register(req.body);
        sendSuccess(res, response, undefined, 201);
      }),
      login: catchAsync(async (req: Request, res: Response) => {
        const response = await authService.login(req.body);
        sendSuccess(res, response);
      }),
      refresh: catchAsync(async (req: Request, res: Response) => {
        const response = await authService.refresh(req.body);
        sendSuccess(res, response);
      }),
      getMe: catchAsync(async (req: Request, res: Response) => {
        const userId = req.user?.id;
        if (!userId) throw new AuthError();
        const user = await authService.getMe(userId);
        sendSuccess(res, user);
      }),
      updateProfile: catchAsync(async (req: Request, res: Response) => {
        const userId = req.user?.id;
        if (!userId) throw new AuthError();
        const updated = await authService.updateProfile(userId, req.body);
        sendSuccess(res, updated);
      }),
      changePassword: catchAsync(async (req: Request, res: Response) => {
        const userId = req.user?.id;
        if (!userId) throw new AuthError();
        await authService.changePassword(userId, req.body);
        sendSuccess(res, undefined, 'Password updated successfully');
      }),
      softDelete: catchAsync(async (req: Request, res: Response) => {
        const userId = req.user?.id;
        if (!userId) throw new AuthError();
        await authService.softDelete(userId);
        sendSuccess(res, undefined, 'Account deleted successfully');
      }),
    };

    const userController = {
      getUsers: catchAsync(async (req: Request, res: Response) => {
        const data = await userService.getUsersList(req.query as types.GetUsersQuery);
        sendSuccess(res, data);
      }),
      getUserById: catchAsync(async (req: Request, res: Response) => {
        const user = await userService.getUserById(req.params.id);
        sendSuccess(res, user);
      }),
      getUserPosts: catchAsync(async (req: Request, res: Response) => {
        const data = await userService.getUserPosts(req.params.id, req.query as types.GetPostsQuery);
        sendSuccess(res, data);
      }),
      hardDeleteUser: catchAsync(async (req: Request, res: Response) => {
        await userService.hardDeleteUser(req.params.id);
        sendSuccess(res, undefined, 'User deleted successfully');
      }),
    };

    const adminController = {
      grantAdmin: catchAsync(async (req: Request, res: Response) => {
        const grantedBy = (req as any).user?.id;
        if (!grantedBy) throw new AuthError();
        const result = await adminService.grantAdmin(req.body, grantedBy);
        sendSuccess(res, result, result.message);
      }),
      revokeAdmin: catchAsync(async (req: Request, res: Response) => {
        const result = await adminService.revokeAdmin(req.body.userId);
        sendSuccess(res, result, result.message);
      }),
      getAdmins: catchAsync(async (req: Request, res: Response) => {
        const admins = await adminService.getAdminsList();
        sendSuccess(res, { admins });
      }),
    };

    // ==========================================
    // Routes
    // ==========================================
    const authRouter = Router();
    authRouter.post('/register', validate(schemas.registerSchema), authController.register);
    authRouter.post('/login', validate(schemas.loginSchema), authController.login);
    authRouter.post('/refresh', validate(schemas.refreshTokenSchema), authController.refresh);
    authRouter.get('/me', requireAuth, authController.getMe);
    authRouter.put('/me', requireAuth, validate(schemas.updateProfileSchema), authController.updateProfile);
    authRouter.put('/password', requireAuth, validate(schemas.changePasswordSchema), authController.changePassword);
    authRouter.delete('/me', requireAuth, authController.softDelete);

    const usersRouter = Router();
    usersRouter.get('/', requireAuth, requireAdmin, validate(schemas.getUsersQuerySchema, 'query'), userController.getUsers);
    usersRouter.get('/:id', requireAuth, validate(schemas.userIdParamSchema, 'params'), userController.getUserById);
    usersRouter.get('/:id/posts', requireAuth, validate(schemas.userIdParamSchema, 'params'), validate(schemas.getPostsQuerySchema, 'query'), userController.getUserPosts);
    usersRouter.delete('/:id', requireAuth, requireSuperAdmin, validate(schemas.userIdParamSchema, 'params'), userController.hardDeleteUser);

    const adminRouter = Router();
    adminRouter.post('/grant', requireAuth, requireSuperAdmin, validate(schemas.grantAdminSchema), adminController.grantAdmin);
    adminRouter.post('/revoke', requireAuth, requireSuperAdmin, validate(schemas.revokeAdminSchema), adminController.revokeAdmin);
    adminRouter.get('/', requireAuth, requireAdmin, adminController.getAdmins);

    // ✅ Create app routes (Categories, Posts, Comments, Likes)
    const appRouter = createAppRoutes(pool);

    // ✅ Mount all routes
    app.use('/api/auth', authRouter);
    app.use('/api/users', usersRouter);
    app.use('/api/admin', adminRouter);
    app.use('/api', appRouter); // ✅ Categories, Posts, Comments, Likes

    app.use(errorHandler);

    app.listen(PORT, () => {
      logger.info(`🚀 Server running on http://localhost:${PORT}`);
      logger.info(`API: http://localhost:${PORT}/api`);
    });
  } catch (err) {
    logger.error('Failed to start', err);
    process.exit(1);
  }
}

startServer();