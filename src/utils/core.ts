// src/utils/core.ts
// Core utilities with NO external dependencies
// Can be imported by any module without circular dependency risks

import crypto from 'crypto';

// ============================================
// Logger Utility
// ============================================

type LogLevel = 'info' | 'warn' | 'error' | 'debug';

interface Logger {
  info: (msg: string, meta?: any) => void;
  warn: (msg: string, meta?: any) => void;
  error: (msg: string, meta?: any) => void;
  debug: (msg: string, meta?: any) => void;
}

const isDev = process.env.NODE_ENV !== 'production';

/**
 * Simple logger utility
 * Replace with winston/pino in production for better features
 */
export const logger: Logger = {
  info: (msg, meta) => {
    console.log(`[INFO] ${new Date().toISOString()} - ${msg}`, meta || '');
  },
  warn: (msg, meta) => {
    console.warn(`[WARN] ${new Date().toISOString()} - ${msg}`, meta || '');
  },
  error: (msg, meta) => {
    console.error(`[ERROR] ${new Date().toISOString()} - ${msg}`, meta || '');
  },
  debug: (msg, meta) => {
    if (isDev) {
      console.debug(`[DEBUG] ${new Date().toISOString()} - ${msg}`, meta || '');
    }
  },
};

// ============================================
// Custom Error Classes
// ============================================

/**
 * Base application error class
 */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number = 500,
    public readonly details?: Record<string, any>
  ) {
    super(message);
    this.name = this.constructor.name;
    Error.captureStackTrace(this, this.constructor);
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      details: this.details,
    };
  }
}

/**
 * Validation failed (400)
 */
export class ValidationError extends AppError {
  constructor(message: string, details?: Record<string, any>) {
    super(message, 'VALIDATION_ERROR', 400, details);
  }
}

/**
 * Authentication failed (401)
 */
export class AuthError extends AppError {
  constructor(message: string = 'Unauthorized', details?: Record<string, any>) {
    super(message, 'AUTH_ERROR', 401, details);
  }
}

/**
 * Forbidden access (403)
 */
export class ForbiddenError extends AppError {
  constructor(message: string = 'Forbidden', details?: Record<string, any>) {
    super(message, 'FORBIDDEN', 403, details);
  }
}

/**
 * Resource not found (404)
 */
export class NotFoundError extends AppError {
  constructor(resource: string, details?: Record<string, any>) {
    super(`${resource} not found`, 'NOT_FOUND', 404, details);
  }
}

/**
 * Conflict (409)
 */
export class ConflictError extends AppError {
  constructor(message: string = 'Conflict', details?: Record<string, any>) {
    super(message, 'CONFLICT', 409, details);
  }
}

/**
 * Rate limit error (429)
 */
export class RateLimitError extends AppError {
  constructor(message: string = 'Too many requests', details?: Record<string, any>) {
    super(message, 'RATE_LIMIT_EXCEEDED', 429, details);
  }
}

// ============================================
// Environment & Secrets
// ============================================

/**
 * Get or generate JWT_SECRET
 * In production - must be set via env
 * In development - generates temporary secret with warning
 */
export const getJWTSecret = (): string => {
  if (process.env.JWT_SECRET) {
    return process.env.JWT_SECRET;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('🚨 JWT_SECRET must be set in production environment!');
  }
  
  const generatedSecret = crypto.randomBytes(64).toString('hex');
  console.log('='.repeat(80));
  console.log('⚠️  JWT_SECRET not found in environment variables!');
  console.log('Generated a temporary random secret for DEVELOPMENT ONLY:');
  console.log(generatedSecret);
  console.log('');
  console.log('📝 Add this to your .env file:');
  console.log(`JWT_SECRET=${generatedSecret}`);
  console.log('');
  console.log('⚠️  This secret will change on every restart!');
  console.log('⚠️  DO NOT use this approach in production!');
  console.log('='.repeat(80));
  
  return generatedSecret;
};

/**
 * Get or generate JWT_REFRESH_SECRET
 */
export const getJWTRefreshSecret = (): string => {
  if (process.env.JWT_REFRESH_SECRET) {
    return process.env.JWT_REFRESH_SECRET;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('🚨 JWT_REFRESH_SECRET must be set in production environment!');
  }
  
  return crypto.randomBytes(64).toString('hex');
};

// ============================================
// Utility Functions
// ============================================

/**
 * Sleep/delay utility
 * @example await sleep(1000); // Wait 1 second
 */
export const sleep = (ms: number): Promise<void> => {
  return new Promise(resolve => setTimeout(resolve, ms));
};

/**
 * Generate random string
 * @example const code = randomString(6); // "a8F3kL"
 */
export const randomString = (length: number = 32): string => {
  return crypto.randomBytes(Math.ceil(length / 2))
    .toString('hex')
    .slice(0, length);
};

/**
 * Generate UUID v4
 * @example const id = generateUUID();
 */
export const generateUUID = (): string => {
  return crypto.randomUUID();
};

/**
 * Safe JSON parse with fallback
 * @example const obj = safeJsonParse<MyType>(jsonString, defaultValue);
 */
export const safeJsonParse = <T>(json: string, fallback: T): T => {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
};

/**
 * Truncate text to specified length
 * @example const excerpt = truncate(longText, 100); // "Long text..."
 */
export const truncate = (text: string, maxLength: number, suffix: string = '...'): string => {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - suffix.length).trim() + suffix;
};

/**
 * Remove undefined/null values from object
 * @example const clean = removeNullish({ a: 1, b: null, c: undefined }); // { a: 1 }
 */
export const removeNullish = <T extends Record<string, any>>(obj: T): Partial<T> => {
  return Object.entries(obj).reduce((acc, [key, value]) => {
    if (value !== null && value !== undefined) {
      acc[key] = value;
    }
    return acc;
  }, {} as any);
};

/**
 * Slug Generation - Generate URL-friendly slug from text
 * Handles Hebrew, English, numbers, and special characters
 * @example const slug = generateSlug('טכנולוגיה 2024!'); // 'technology-2024'
 */
export const generateSlug = (text: string): string => {
  // Basic transliteration map for Hebrew
  const hebrewMap: Record<string, string> = {
    'א': 'a', 'ב': 'b', 'ג': 'g', 'ד': 'd', 'ה': 'h',
    'ו': 'v', 'ז': 'z', 'ח': 'ch', 'ט': 't', 'י': 'y',
    'כ': 'k', 'ך': 'k', 'ל': 'l', 'מ': 'm', 'ם': 'm',
    'נ': 'n', 'ן': 'n', 'ס': 's', 'ע': 'a', 'פ': 'p',
    'ף': 'p', 'צ': 'tz', 'ץ': 'tz', 'ק': 'k', 'ר': 'r',
    'ש': 'sh', 'ת': 't',
  };

  let slug = text.toLowerCase().trim();
  
  // Transliterate Hebrew characters
  slug = slug.split('').map(char => hebrewMap[char] || char).join('');
  
  // Remove special characters and normalize
  slug = slug
    .replace(/[^\w\s-]/g, '') // Remove special chars
    .replace(/[\s_]+/g, '-')  // Replace spaces/underscores with dash
    .replace(/-+/g, '-')      // Replace multiple dashes with single dash
    .replace(/^-+|-+$/g, ''); // Remove leading/trailing dashes
  
  return slug || 'untitled';
};

/**
 * Sanitize search query for SQL LIKE/ILIKE
 * Escapes special characters: %, _, \
 * @example const safe = sanitizeSearchQuery("100% test_"); // "100\% test\_"
 */
export const sanitizeSearchQuery = (query: string): string => {
  return query
    .replace(/\\/g, '\\\\')  // Escape backslash first
    .replace(/%/g, '\\%')    // Escape percent
    .replace(/_/g, '\\_')    // Escape underscore
    .trim();
};

/**
 * Calculate token expiry date
 * @example const expiresAt = getTokenExpiry('7d');
 */
export const getTokenExpiry = (expiresIn: string): Date => {
  const units: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  
  const match = expiresIn.match(/^(\d+)([smhd])$/);
  if (!match) throw new Error('Invalid expiresIn format');
  
  const [, amount, unit] = match;
  const ms = parseInt(amount) * units[unit];
  
  return new Date(Date.now() + ms);
};

// ============================================
// Pagination Helper
// ============================================

export interface PaginationParams {
  page: number;
  limit: number;
  total: number;
}

export interface PaginationResult {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

/**
 * Generate pagination metadata
 */
export const paginate = (params: PaginationParams): PaginationResult => {
  const { page, limit, total } = params;
  const totalPages = Math.ceil(total / limit);

  return {
    total,
    page,
    limit,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
};

// ============================================
// Additional String Helpers
// ============================================

/**
 * Alias for generateSlug (for compatibility)
 */
export const slugify = generateSlug;

/**
 * Alias for truncate (for compatibility)
 */
export const truncateText = truncate;