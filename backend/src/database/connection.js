const { Pool } = require('pg');
const logger = require('../utils/logger');

let pool;

const config = {
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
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

async function initializeDatabase() {
  try {
    pool = new Pool(config);
    
    // Test connection
    const client = await pool.connect();
    await client.query('SELECT NOW()');
    client.release();
    
    logger.info('Database connection established');
    return pool;
  } catch (error) {
    logger.error('Database connection failed:', error);
    throw error;
  }
}

async function query(text, params) {
  try {
    const start = Date.now();
    const result = await pool.query(text, params);
    const duration = Date.now() - start;
    
    logger.debug('Executed query', {
      text: text.substring(0, 100),
      duration,
      rows: result.rowCount
    });
    
    return result;
  } catch (error) {
    logger.error('Database query error:', { error: error.message, query: text });
    throw error;
  }
}

async function getClient() {
  return await pool.connect();
}

async function transaction(callback) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Health check
async function healthCheck() {
  try {
    const result = await query('SELECT 1 as status');
    return result.rows[0].status === 1;
  } catch (error) {
    logger.error('Database health check failed:', error);
    return false;
  }
}

// Close pool
async function close() {
  if (pool) {
    await pool.end();
    logger.info('Database pool closed');
  }
}

module.exports = {
  initializeDatabase,
  query,
  getClient,
  transaction,
  healthCheck,
  close,
  pool: () => pool
};
