import { Pool, PoolClient, QueryResult, PoolConfig } from 'pg';
import logger from '../utils/logger';
import { DatabaseConfig } from '../types';

let pool: Pool | null = null;

interface DatabaseConnectionConfig extends PoolConfig {
  connectionString?: string;
  ssl?: {
    rejectUnauthorized: boolean;
  };
}

const config: DatabaseConnectionConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  database: process.env.DB_NAME || 'leadforge',
  user: process.env.DB_USER || 'leadforge',
  password: process.env.DB_PASSWORD || 'password',
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
};

// Use DATABASE_URL if provided (for production/Heroku)
if (process.env.DATABASE_URL) {
  config.connectionString = process.env.DATABASE_URL;
  if (process.env.NODE_ENV === 'production') {
    config.ssl = { rejectUnauthorized: false };
  }
}

/**
 * Initialize database connection pool
 */
export async function initializeDatabase(): Promise<Pool> {
  try {
    pool = new Pool(config);
    
    // Test connection
    const client = await pool.connect();
    await client.query('SELECT NOW()');
    client.release();
    
    logger.info('Database connection established', {
      host: config.host,
      database: config.database,
      max_connections: config.max
    });
    
    return pool;
  } catch (error) {
    logger.error('Database connection failed:', error);
    throw error;
  }
}

/**
 * Execute a database query
 */
export async function query<T = any>(
  text: string, 
  params?: any[]
): Promise<QueryResult<T>> {
  if (!pool) {
    throw new Error('Database pool not initialized. Call initializeDatabase() first.');
  }

  try {
    const start = Date.now();
    const result = await pool.query<T>(text, params);
    const duration = Date.now() - start;
    
    logger.debug('Executed query', {
      text: text.substring(0, 100) + (text.length > 100 ? '...' : ''),
      duration,
      rows: result.rowCount,
      params: params ? '[PARAMS_PROVIDED]' : undefined
    });
    
    return result;
  } catch (error: any) {
    logger.error('Database query error:', { 
      error: error.message, 
      query: text.substring(0, 200),
      code: error.code,
      detail: error.detail
    });
    throw error;
  }
}

/**
 * Get a database client for manual connection management
 */
export async function getClient(): Promise<PoolClient> {
  if (!pool) {
    throw new Error('Database pool not initialized. Call initializeDatabase() first.');
  }
  
  return await pool.connect();
}

/**
 * Execute queries within a transaction
 */
export async function transaction<T>(
  callback: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (!pool) {
    throw new Error('Database pool not initialized. Call initializeDatabase() first.');
  }

  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    logger.debug('Transaction started');
    
    const result = await callback(client);
    
    await client.query('COMMIT');
    logger.debug('Transaction committed');
    
    return result;
  } catch (error: any) {
    await client.query('ROLLBACK');
    logger.warn('Transaction rolled back', { error: error.message });
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Health check for database connectivity
 */
export async function healthCheck(): Promise<boolean> {
  try {
    const result = await query<{ status: number }>('SELECT 1 as status');
    return result.rows[0]?.status === 1;
  } catch (error) {
    logger.error('Database health check failed:', error);
    return false;
  }
}

/**
 * Close database connection pool
 */
export async function close(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
    logger.info('Database pool closed');
  }
}

/**
 * Get the current pool instance
 */
export function getPool(): Pool | null {
  return pool;
}

/**
 * Database utility functions
 */
export const db = {
  query,
  getClient,
  transaction,
  healthCheck,
  close,
  getPool
};

export default db;
