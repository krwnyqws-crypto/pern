// src/middleware/auth.ts
// Authentication & Authorization Middleware

import { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { 
  verifyToken, 
  catchAsync, 
  AuthError, 
  ForbiddenError,
  logger 
} from '../utils/index';
import { getDatabaseLifecycle } from '../config/database';

// ==========================================
// Types
// ==========================================

export interface AuthenticatedUser {
  id: string;
  role: string;
  effectiveRole?: string;
  adminLevel?: 'ADMIN' | 'SUPER_ADMIN';
  isAdmin?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

// ==========================================
// 1. requireAuth - בדיקה שהמשתמש מחובר
// ==========================================

export const requireAuth = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AuthError('No token provided');
    }

    const token = authHeader.substring(7);

    try {
      const decoded = verifyToken(token) as any;

      if (!decoded || !decoded.id) {
        throw new AuthError('Invalid token');
      }

      // הוסף את המשתמש ל-request
      req.user = {
        id: decoded.id,
        role: decoded.role || 'USER',
      };

      logger.debug('User authenticated', { userId: req.user.id });
      next();
    } catch (error) {
      throw new AuthError('Invalid or expired token');
    }
  }
);

// ==========================================
// 2. requireAdmin - דורש הרשאות אדמין
// ==========================================

export const requireAdmin = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    // ודא שהמשתמש מחובר
    if (!req.user?.id) {
      throw new AuthError('Authentication required');
    }

    const userId = req.user.id;
    const pool = getDatabaseLifecycle().getPool();

    // בדוק בטבלת admins
    const result = await pool.query<{ admin_level: string }>(
      'SELECT admin_level FROM admins WHERE user_id = $1',
      [userId]
    );

    if (!result.rows[0]) {
      logger.warn('Admin access denied', { userId });
      throw new ForbiddenError('Admin access required');
    }

    // הוסף את פרטי האדמין ל-request
    req.user.adminLevel = result.rows[0].admin_level as 'ADMIN' | 'SUPER_ADMIN';
    req.user.effectiveRole = req.user.adminLevel;
    req.user.isAdmin = true;

    logger.debug('Admin access granted', { 
      userId, 
      adminLevel: req.user.adminLevel 
    });

    next();
  }
);

// ==========================================
// 3. requireSuperAdmin - דורש הרשאות Super Admin
// ==========================================

export const requireSuperAdmin = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    // ודא שהמשתמש מחובר
    if (!req.user?.id) {
      throw new AuthError('Authentication required');
    }

    const userId = req.user.id;
    const pool = getDatabaseLifecycle().getPool();

    // בדוק שהוא Super Admin
    const result = await pool.query<{ admin_level: string }>(
      `SELECT admin_level 
       FROM admins 
       WHERE user_id = $1 
       AND admin_level = 'SUPER_ADMIN'`,
      [userId]
    );

    if (!result.rows[0]) {
      logger.warn('Super Admin access denied', { userId });
      throw new ForbiddenError('Super Admin access required');
    }

    // הוסף את פרטי האדמין ל-request
    req.user.adminLevel = 'SUPER_ADMIN';
    req.user.effectiveRole = 'SUPER_ADMIN';
    req.user.isAdmin = true;

    logger.debug('Super Admin access granted', { userId });

    next();
  }
);

// ==========================================
// 4. requireRole - בדיקת תפקידים ספציפיים (Deprecated - שמור לתאימות)
// ==========================================

/**
 * @deprecated השתמש ב-requireAdmin או requireSuperAdmin במקום
 */
export const requireRole = (...roles: string[]) => {
  return catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) {
      throw new AuthError('Authentication required');
    }

    const pool = getDatabaseLifecycle().getPool();

    // בדוק אם המשתמש אדמין
    const adminResult = await pool.query<{ admin_level: string }>(
      'SELECT admin_level FROM admins WHERE user_id = $1',
      [req.user.id]
    );

    const effectiveRole = adminResult.rows[0]?.admin_level || 'USER';

    if (!roles.includes(effectiveRole)) {
      logger.warn('Role access denied', { 
        userId: req.user.id, 
        required: roles, 
        actual: effectiveRole 
      });
      throw new ForbiddenError(`Required role: ${roles.join(' or ')}`);
    }

    req.user.effectiveRole = effectiveRole;
    req.user.adminLevel = adminResult.rows[0]?.admin_level as any;
    req.user.isAdmin = !!adminResult.rows[0];

    next();
  });
};

// ==========================================
// 5. checkAdminStatus - Middleware עזר לבדיקת סטטוס (לא מחייב)
// ==========================================

/**
 * בודק אם המשתמש הוא אדמין אבל לא מחייב זאת
 * שימושי כאשר רוצים להציג מידע שונה לאדמינים
 */
export const checkAdminStatus = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) {
      return next();
    }

    const pool = getDatabaseLifecycle().getPool();

    try {
      const result = await pool.query<{ admin_level: string }>(
        'SELECT admin_level FROM admins WHERE user_id = $1',
        [req.user.id]
      );

      if (result.rows[0]) {
        req.user.adminLevel = result.rows[0].admin_level as 'ADMIN' | 'SUPER_ADMIN';
        req.user.effectiveRole = req.user.adminLevel;
        req.user.isAdmin = true;
      }
    } catch (error) {
      logger.error('Error checking admin status', error);
    }

    next();
  }
);

// ==========================================
// 6. requireSelfOrAdmin - דורש שהמשתמש הוא עצמו או אדמין
// ==========================================

/**
 * מאפשר גישה רק אם:
 * 1. המשתמש ניגש למשאב שלו (userId === req.params.id)
 * 2. המשתמש הוא אדמין
 */
export const requireSelfOrAdmin = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) {
      throw new AuthError('Authentication required');
    }

    const targetUserId = req.params.id || req.params.userId;
    const currentUserId = req.user.id;

    // אם זה המשתמש עצמו - אפשר גישה
    if (targetUserId === currentUserId) {
      return next();
    }

    // אחרת, בדוק אם הוא אדמין
    const pool = getDatabaseLifecycle().getPool();

    const result = await pool.query<{ admin_level: string }>(
      'SELECT admin_level FROM admins WHERE user_id = $1',
      [currentUserId]
    );

    if (!result.rows[0]) {
      throw new ForbiddenError('You can only access your own resources');
    }

    // המשתמש הוא אדמין - הוסף את המידע
    req.user.adminLevel = result.rows[0].admin_level as 'ADMIN' | 'SUPER_ADMIN';
    req.user.effectiveRole = req.user.adminLevel;
    req.user.isAdmin = true;

    next();
  }
);

// ==========================================
// Export All
// ==========================================

export default {
  requireAuth,
  requireAdmin,
  requireSuperAdmin,
  requireRole,
  checkAdminStatus,
  requireSelfOrAdmin,
};