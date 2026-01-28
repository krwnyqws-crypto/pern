// src/config/database.ts
// Database Configuration & Lifecycle - imports only from core.ts

import { Pool, PoolClient, PoolConfig } from 'pg';
import { logger, AppError } from '../utils/core';

// ==========================================
// Configuration & Types
// ==========================================

/**
 * Database connection configuration interface
 */
export interface DatabaseConfig extends PoolConfig {
  user: string;
  password: string;
  host: string;
  port: number;
  database: string;
  max: number;
  min?: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
}

/**
 * Database health check result
 */
export interface HealthCheckResult {
  isHealthy: boolean;
  latency: number;
  error?: string;
  poolStats?: {
    total: number;
    idle: number;
    waiting: number;
  };
}

/**
 * Validate required environment variables
 */
const validateEnvVars = (): void => {
  const required = ['PGHOST', 'PGPORT', 'PGDATABASE', 'PGUSER', 'PGPASSWORD'];
  const missing = required.filter(key => !process.env[key]);
  
  if (missing.length > 0) {
    const error = `Missing required environment variables: ${missing.join(', ')}`;
    logger.error(error);
    throw new Error(error);
  }
};

/**
 * Get database configuration from environment variables
 */
export const getDatabaseConfig = (): DatabaseConfig => {
  validateEnvVars();
  
  const config: DatabaseConfig = {
    user: process.env.PGUSER as string,
    password: process.env.PGPASSWORD as string,
    host: process.env.PGHOST as string,
    port: parseInt(process.env.PGPORT as string, 10),
    database: process.env.PGDATABASE as string,
    
    max: parseInt(process.env.PGPOOL_MAX || '20', 10),
    min: parseInt(process.env.PGPOOL_MIN || '2', 10),
    idleTimeoutMillis: parseInt(process.env.PGPOOL_IDLE_TIMEOUT || '30000', 10),
    connectionTimeoutMillis: parseInt(process.env.PGPOOL_CONNECTION_TIMEOUT || '5000', 10),
    
    allowExitOnIdle: process.env.NODE_ENV !== 'production',
  };
  
  logger.debug('Database configuration loaded', {
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    poolMax: config.max,
    poolMin: config.min,
  });
  
  return config;
};

/**
 * Get connection info string (for logging)
 */
export const getConnectionInfo = (config: DatabaseConfig): string => {
  return `${config.user}@${config.host}:${config.port}/${config.database}`;
};

/**
 * Validate database configuration
 */
export const validateDatabaseConfig = (config: DatabaseConfig): string[] => {
  const warnings: string[] = [];
  
  if (config.max < config.min!) {
    warnings.push(`Pool max (${config.max}) is less than min (${config.min})`);
  }
  
  if (config.max > 50) {
    warnings.push(`Pool max (${config.max}) is very high`);
  }
  
  if (config.idleTimeoutMillis < 10000) {
    warnings.push(`Idle timeout (${config.idleTimeoutMillis}ms) is very low`);
  }
  
  if (process.env.NODE_ENV === 'production') {
    if (config.password === 'password' || config.password === 'postgres') {
      warnings.push('⚠️  Using default password in production!');
    }
  }
  
  return warnings;
};

// ==========================================
// Health Checks & Diagnostics
// ==========================================

/**
 * Perform database health check
 */
export const checkDatabaseHealth = async (pool: Pool): Promise<HealthCheckResult> => {
  const startTime = Date.now();
  
  try {
    await pool.query('SELECT 1 as health_check');
    
    const latency = Date.now() - startTime;
    
    const poolStats = {
      total: pool.totalCount,
      idle: pool.idleCount,
      waiting: pool.waitingCount,
    };
    
    logger.debug('Database health check passed', { latency, poolStats });
    
    return {
      isHealthy: true,
      latency,
      poolStats,
    };
  } catch (error) {
    const latency = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    logger.error('Database health check failed', { latency, error: errorMessage });
    
    return {
      isHealthy: false,
      latency,
      error: errorMessage,
    };
  }
};

/**
 * Test database connection with detailed diagnostics
 */
export const testDatabaseConnection = async (pool: Pool): Promise<void> => {
  const startTime = Date.now();
  
  try {
    logger.info('Testing database connection...');
    
    const basicResult = await pool.query('SELECT NOW() as current_time, version() as pg_version');
    const pgVersion = basicResult.rows[0].pg_version;
    const serverTime = basicResult.rows[0].current_time;
    
    logger.info('✅ Basic query test passed', {
      pgVersion: pgVersion.split(',')[0],
      serverTime,
    });
    
    const tablesResult = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);
    
    const tables = tablesResult.rows.map((row: { table_name: string }) => row.table_name);
    
    if (tables.length === 0) {
      logger.warn('⚠️  No tables found in database');
    } else {
      logger.info('✅ Tables exist', { count: tables.length, tables });
    }
    
    logger.info('📊 Pool statistics', {
      total: pool.totalCount,
      idle: pool.idleCount,
      waiting: pool.waitingCount,
    });
    
    const duration = Date.now() - startTime;
    logger.info(`✅ Database connection test completed in ${duration}ms`);
    
  } catch (error) {
    const duration = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    logger.error(`❌ Database connection test failed after ${duration}ms`, {
      error: errorMessage,
    });
    
    throw new AppError(
      'Database connection test failed',
      'DATABASE_CONNECTION_ERROR',
      503,
      { error: errorMessage }
    );
  }
};

/**
 * Check if table exists
 */
export const tableExists = async (pool: Pool, tableName: string): Promise<boolean> => {
  try {
    const result = await pool.query(
      `SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = $1
      ) as exists`,
      [tableName]
    );
    
    return result.rows[0]?.exists || false;
  } catch (error) {
    logger.error('Failed to check table existence', { tableName, error });
    return false;
  }
};

/**
 * Get database tables
 */
export const getDatabaseTables = async (pool: Pool): Promise<string[]> => {
  try {
    const result = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);
    
    return result.rows.map((row: { table_name: string }) => row.table_name);
  } catch (error) {
    logger.error('Failed to get database tables', error);
    return [];
  }
};

// ==========================================
// Database Lifecycle Manager
// ==========================================

/**
 * Database lifecycle manager
 * Singleton pattern for managing database connection pool
 */
export class DatabaseLifecycle {
  private pool: Pool | null = null;
  private isShuttingDown: boolean = false;
  
  /**
   * Initialize database connection pool
   */
  async initialize(): Promise<Pool> {
    if (this.pool) {
      logger.warn('Database pool already initialized');
      return this.pool;
    }
    
    try {
      logger.info('🔌 Initializing database connection...');
      
      const config = getDatabaseConfig();
      
      const warnings = validateDatabaseConfig(config);
      if (warnings.length > 0) {
        warnings.forEach(warning => logger.warn(warning));
      }
      
      this.pool = new Pool(config);
      
      this.pool.on('error', (err) => {
        logger.error('💥 Unexpected database pool error', {
          message: err.message,
          code: (err as any).code,
        });
      });
      
      this.pool.on('connect', () => {
        logger.debug('✅ New database connection established');
      });
      
      await testDatabaseConnection(this.pool);
      
      const connectionInfo = getConnectionInfo(config);
      logger.info(`✅ Database connected: ${connectionInfo}`);
      logger.info(`📊 Pool settings: min=${config.min}, max=${config.max}`);
      
      return this.pool;
      
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      
      logger.error('❌ Failed to initialize database', { error: errorMessage });
      
      if (this.pool) {
        await this.pool.end().catch(() => {});
        this.pool = null;
      }
      
      throw new AppError(
        'Failed to initialize database connection',
        'DATABASE_INIT_ERROR',
        503,
        { error: errorMessage }
      );
    }
  }
  
  /**
   * Get current pool instance
   */
  getPool(): Pool {
    if (!this.pool) {
      throw new AppError(
        'Database not initialized. Call initialize() first',
        'DATABASE_NOT_INITIALIZED',
        500
      );
    }
    
    return this.pool;
  }
  
  /**
   * Check if database is initialized
   */
  isInitialized(): boolean {
    return this.pool !== null;
  }
  
  /**
   * Gracefully shutdown database
   */
  async shutdown(timeoutMs: number = 10000): Promise<void> {
    if (!this.pool) {
      logger.debug('Database pool not initialized');
      return;
    }
    
    if (this.isShuttingDown) {
      logger.warn('Database shutdown already in progress');
      return;
    }
    
    this.isShuttingDown = true;
    
    try {
      logger.info('🔌 Shutting down database connection...');
      
      logger.info('📊 Final pool statistics', {
        total: this.pool.totalCount,
        idle: this.pool.idleCount,
        waiting: this.pool.waitingCount,
      });
      
      const timeoutPromise = new Promise<void>((_, reject) => {
        setTimeout(() => {
          reject(new Error(`Database shutdown timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      });
      
      await Promise.race([
        this.pool.end(),
        timeoutPromise,
      ]);
      
      this.pool = null;
      logger.info('✅ Database connection closed gracefully');
      
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      logger.error('❌ Error during database shutdown', { error: errorMessage });
      
      if (this.pool) {
        this.pool.removeAllListeners();
        await this.pool.end().catch(() => {});
        this.pool = null;
      }
      
      throw new AppError(
        'Failed to shutdown database gracefully',
        'DATABASE_SHUTDOWN_ERROR',
        500,
        { error: errorMessage }
      );
    } finally {
      this.isShuttingDown = false;
    }
  }
  
  /**
   * Force shutdown database (immediate)
   */
  async forceShutdown(): Promise<void> {
    if (!this.pool) {
      return;
    }
    
    logger.warn('⚠️  Force shutting down database');
    
    try {
      this.pool.removeAllListeners();
      await this.pool.end();
      this.pool = null;
      logger.info('✅ Database force closed');
    } catch (error) {
      logger.error('❌ Error during force shutdown', error);
      this.pool = null;
    }
  }
}

// Singleton instance
let dbLifecycleInstance: DatabaseLifecycle | null = null;

/**
 * Get singleton database lifecycle instance
 */
export const getDatabaseLifecycle = (): DatabaseLifecycle => {
  if (!dbLifecycleInstance) {
    dbLifecycleInstance = new DatabaseLifecycle();
  }
  return dbLifecycleInstance;
};

/**
 * Setup graceful shutdown handlers
 */
export const setupDatabaseShutdownHandlers = (lifecycle: DatabaseLifecycle): void => {
  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, closing database...`);
    
    try {
      await lifecycle.shutdown(10000);
      process.exit(0);
    } catch (error) {
      logger.error('Failed to shutdown database gracefully', error);
      await lifecycle.forceShutdown();
      process.exit(1);
    }
  };
  
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  
  process.on('unhandledRejection', async (reason) => {
    logger.error('Unhandled rejection, shutting down...', { reason });
    await lifecycle.forceShutdown();
    process.exit(1);
  });
  
  process.on('uncaughtException', async (error) => {
    logger.error('Uncaught exception, shutting down...', { error });
    await lifecycle.forceShutdown();
    process.exit(1);
  });
};