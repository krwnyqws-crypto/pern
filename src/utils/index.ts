// src/utils/index.ts
// Central utilities file - everything in one place for simplicity

import { Request, Response, NextFunction, RequestHandler } from 'express';
import { Pool } from 'pg';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import Joi from 'joi';
import rateLimit from 'express-rate-limit';
import { getDatabaseLifecycle } from '../config/database';
import { JwtPayload } from '../types';


// ==========================================
// Re-export everything from core
// ==========================================
export * from './core';

import {
  logger,
  AppError,
  ValidationError,
  AuthError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  RateLimitError,
  getJWTSecret,
  getJWTRefreshSecret,
} from './core';

// ==========================================
// Auth & JWT - Password hashing and tokens
// ==========================================

const JWT_SECRET = getJWTSecret();
const JWT_REFRESH_SECRET = getJWTRefreshSecret();
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '15m';
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || '7d';
const BCRYPT_ROUNDS = parseInt(process.env.BCRYPT_ROUNDS || '10', 10);

export interface TokenPayload {
  id: string;
  role: string;
  iat?: number;  // Issued at (JWT standard)
  exp?: number;  // Expiration (JWT standard)
}

// Type for payload before signing (without JWT fields)
export interface TokenPayloadInput {
  id: string;
  role: string;
}

/**
 * Hash a password using bcrypt
 */
export const hashPassword = async (password: string): Promise<string> => {
  try {
    const salt = await bcrypt.genSalt(BCRYPT_ROUNDS);
    return await bcrypt.hash(password, salt);
  } catch (error) {
    throw new AppError('Failed to hash password', 'HASH_ERROR', 500);
  }
};

/**
 * Compare a plain password with a hashed password
 */
export const comparePassword = async (
  plainPassword: string,
  hashedPassword: string
): Promise<boolean> => {
  try {
    return await bcrypt.compare(plainPassword, hashedPassword);
  } catch (error) {
    throw new AppError('Failed to compare passwords', 'COMPARE_ERROR', 500);
  }
};

/**
 * Sign an access token (short-lived)
 */
export const signAccessToken = (payload: TokenPayloadInput): string => {
  try {
    // Create clean payload without exp/iat (JWT will add them)
    const tokenPayload = {
      id: payload.id,
      role: payload.role,
    };
    
    return jwt.sign(
      tokenPayload,
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN } as jwt.SignOptions
    );
  } catch (error) {
    throw new AppError('Failed to sign access token', 'TOKEN_SIGN_ERROR', 500);
  }
};

/**
 * Sign a refresh token (long-lived)
 */
export const signRefreshToken = (payload: TokenPayloadInput): string => {
  try {
    // Create clean payload without exp/iat (JWT will add them)
    const tokenPayload = {
      id: payload.id,
      role: payload.role,
    };
    
    return jwt.sign(
      tokenPayload,
      JWT_REFRESH_SECRET,
      { expiresIn: JWT_REFRESH_EXPIRES_IN } as jwt.SignOptions
    );
  } catch (error) {
    throw new AppError('Failed to sign refresh token', 'TOKEN_SIGN_ERROR', 500);
  }
};

/**
 * Verify a JWT token (works for both access and refresh tokens)
 */
export const verifyToken = (token: string, isRefreshToken: boolean = false): TokenPayload => {
  try {
    const secret = isRefreshToken ? JWT_REFRESH_SECRET : JWT_SECRET;
    return jwt.verify(token, secret) as TokenPayload;
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new AppError('Token has expired', 'TOKEN_EXPIRED', 401);
    }
    if (error instanceof jwt.JsonWebTokenError) {
      throw new AppError('Invalid token', 'INVALID_TOKEN', 401);
    }
    throw new AppError('Token verification failed', 'TOKEN_VERIFY_ERROR', 401);
  }
};

/**
 * Decode a token without verification
 */
export const decodeToken = (token: string): any => {
  try {
    return jwt.decode(token);
  } catch (error) {
    return null;
  }
};

// ==========================================
// Middleware - Authentication & Authorization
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

/**
 * Require authentication - verify JWT token
 */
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

/**
 * Require admin privileges
 */
export const requireAdmin = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) {
      throw new AuthError('Authentication required');
    }

    const userId = req.user.id;
    const pool = getDatabaseLifecycle().getPool();

    const result = await pool.query<{ admin_level: string }>(
      'SELECT admin_level FROM admins WHERE user_id = $1',
      [userId]
    );

    if (!result.rows[0]) {
      logger.warn('Admin access denied', { userId });
      throw new ForbiddenError('Admin access required');
    }

    req.user.adminLevel = result.rows[0].admin_level as 'ADMIN' | 'SUPER_ADMIN';
    req.user.effectiveRole = req.user.adminLevel;
    req.user.isAdmin = true;

    logger.debug('Admin access granted', { userId, adminLevel: req.user.adminLevel });
    next();
  }
);

/**
 * Require super admin privileges
 */
export const requireSuperAdmin = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) {
      throw new AuthError('Authentication required');
    }

    const userId = req.user.id;
    const pool = getDatabaseLifecycle().getPool();

    const result = await pool.query<{ admin_level: string }>(
      `SELECT admin_level FROM admins WHERE user_id = $1 AND admin_level = 'SUPER_ADMIN'`,
      [userId]
    );

    if (!result.rows[0]) {
      logger.warn('Super Admin access denied', { userId });
      throw new ForbiddenError('Super Admin access required');
    }

    req.user.adminLevel = 'SUPER_ADMIN';
    req.user.effectiveRole = 'SUPER_ADMIN';
    req.user.isAdmin = true;

    logger.debug('Super Admin access granted', { userId });
    next();
  }
);

/**
 * Require specific role(s) - checks admin table
 * @deprecated Use requireAdmin or requireSuperAdmin instead
 */
export const requireRole = (...roles: string[]) => {
  return catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) {
      throw new AuthError('Authentication required');
    }

    const pool = getDatabaseLifecycle().getPool();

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

/**
 * Check admin status without requiring it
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

/**
 * Require user is accessing their own resource OR is an admin
 */
export const requireSelfOrAdmin = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) {
      throw new AuthError('Authentication required');
    }

    const targetUserId = req.params.id || req.params.userId;
    const currentUserId = req.user.id;

    if (targetUserId === currentUserId) {
      return next();
    }

    const pool = getDatabaseLifecycle().getPool();

    const result = await pool.query<{ admin_level: string }>(
      'SELECT admin_level FROM admins WHERE user_id = $1',
      [currentUserId]
    );

    if (!result.rows[0]) {
      throw new ForbiddenError('You can only access your own resources');
    }

    req.user.adminLevel = result.rows[0].admin_level as 'ADMIN' | 'SUPER_ADMIN';
    req.user.effectiveRole = req.user.adminLevel;
    req.user.isAdmin = true;

    next();
  }
);

// ==========================================
// Validation Middleware
// ==========================================

/**
 * Validation middleware using Joi
 */
export const validate = (
  schema: Joi.ObjectSchema,
  source: 'body' | 'query' | 'params' = 'body'
) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const dataToValidate = req[source];

    const { error, value } = schema.validate(dataToValidate, {
      abortEarly: false,
      stripUnknown: true,
      convert: true,
    });

    if (error) {
      const details = error.details.reduce((acc, detail) => {
        const key = detail.path.join('.');
        acc[key] = detail.message;
        return acc;
      }, {} as Record<string, string>);

      throw new ValidationError('Validation failed', details);
    }

    req[source] = value;
    next();
  };
};

// ==========================================
// Rate Limiting
// ==========================================

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    throw new RateLimitError('Too many requests, please try again later');
  },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  handler: (req, res) => {
    throw new RateLimitError('Too many authentication attempts, please try again later');
  },
});

export const createLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  handler: (req, res) => {
    throw new RateLimitError('Too many creation requests, please slow down');
  },
});

export const rateLimiters = {
  api: apiLimiter,
  auth: authLimiter,
  create: createLimiter,
};

// ==========================================
// Response Handlers
// ==========================================

export interface SuccessResponse<T = any> {
  success: true;
  data?: T;
  message?: string;
}

export interface ErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, any>;
    stack?: string;
  };
}

/**
 * Send success response
 */
export const sendSuccess = <T = any>(
  res: Response,
  data?: T,
  message?: string,
  statusCode: number = 200
): Response => {
  const response: SuccessResponse<T> = { success: true };

  if (data !== undefined) response.data = data;
  if (message) response.message = message;

  return res.status(statusCode).json(response);
};

/**
 * Send error response
 */
export const sendError = (
  res: Response,
  code: string,
  message: string,
  statusCode: number = 500,
  details?: Record<string, any>,
  stack?: string
): Response => {
  const response: ErrorResponse = {
    success: false,
    error: { code, message },
  };

  if (details) response.error.details = details;
  if (process.env.NODE_ENV === 'development' && stack) {
    response.error.stack = stack;
  }

  return res.status(statusCode).json(response);
};

// ==========================================
// Error Handler Middleware
// ==========================================

/**
 * Global error handler
 */
export const errorHandler = (
  err: Error | AppError,
  req: Request,
  res: Response,
  next: NextFunction
): Response => {
  let statusCode = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'An unexpected error occurred';
  let details: Record<string, any> | undefined;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;

    logger.warn(`Error: ${code}`, {
      message: err.message,
      statusCode: err.statusCode,
      path: req.path,
      method: req.method,
    });
  } else {
    logger.error('Unhandled error', {
      error: err.message,
      stack: err.stack,
      path: req.path,
      method: req.method,
    });

    if (process.env.NODE_ENV !== 'production') {
      message = err.message;
    }
  }

  return sendError(
    res,
    code,
    message,
    statusCode,
    details,
    process.env.NODE_ENV === 'development' ? err.stack : undefined
  );
};

// ==========================================
// Async Handler
// ==========================================

/**
 * Wrap async handlers to catch errors
 */
export function catchAsync(fn: RequestHandler): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export const verifyRefreshToken = (token: string): JwtPayload => {
  try {
    return jwt.verify(token, JWT_SECRET) as JwtPayload;
  } catch (error) {
    throw new AppError('Invalid or expired refresh token', 'INVALID_TOKEN', 401);
  }
};
