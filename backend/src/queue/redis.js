const Redis = require('redis');
const logger = require('../utils/logger');

let client;
let subscriber;
let publisher;

const config = {
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379,
  retryDelayOnFailover: 100,
  enableReadyCheck: false,
  maxRetriesPerRequest: null,
  lazyConnect: true
};

// Use REDIS_URL if provided (for production/Heroku)
if (process.env.REDIS_URL) {
  config.url = process.env.REDIS_URL;
}

async function initializeRedis() {
  try {
    // Main client
    client = Redis.createClient(config);
    
    client.on('error', (err) => {
      logger.error('Redis Client Error:', err);
    });
    
    client.on('connect', () => {
      logger.info('Redis client connected');
    });
    
    client.on('ready', () => {
      logger.info('Redis client ready');
    });

    await client.connect();

    // Publisher for pub/sub
    publisher = client.duplicate();
    await publisher.connect();

    // Subscriber for pub/sub
    subscriber = client.duplicate();
    await subscriber.connect();

    logger.info('Redis initialized successfully');
    return client;
  } catch (error) {
    logger.error('Redis initialization failed:', error);
    throw error;
  }
}

// Get Redis client
function getClient() {
  if (!client) {
    throw new Error('Redis client not initialized');
  }
  return client;
}

// Get publisher
function getPublisher() {
  if (!publisher) {
    throw new Error('Redis publisher not initialized');
  }
  return publisher;
}

// Get subscriber
function getSubscriber() {
  if (!subscriber) {
    throw new Error('Redis subscriber not initialized');
  }
  return subscriber;
}

// Health check
async function healthCheck() {
  try {
    if (!client) return false;
    const result = await client.ping();
    return result === 'PONG';
  } catch (error) {
    logger.error('Redis health check failed:', error);
    return false;
  }
}

// Close connections
async function close() {
  try {
    if (client) {
      await client.quit();
      logger.info('Redis client closed');
    }
    if (publisher) {
      await publisher.quit();
      logger.info('Redis publisher closed');
    }
    if (subscriber) {
      await subscriber.quit();
      logger.info('Redis subscriber closed');
    }
  } catch (error) {
    logger.error('Error closing Redis connections:', error);
  }
}

// Cache helpers
async function setCache(key, value, ttl = 3600) {
  try {
    const serialized = JSON.stringify(value);
    if (ttl) {
      await client.setEx(key, ttl, serialized);
    } else {
      await client.set(key, serialized);
    }
  } catch (error) {
    logger.error('Cache set error:', error);
  }
}

async function getCache(key) {
  try {
    const value = await client.get(key);
    return value ? JSON.parse(value) : null;
  } catch (error) {
    logger.error('Cache get error:', error);
    return null;
  }
}

async function deleteCache(key) {
  try {
    await client.del(key);
  } catch (error) {
    logger.error('Cache delete error:', error);
  }
}

async function deleteCachePattern(pattern) {
  try {
    const keys = await client.keys(pattern);
    if (keys.length > 0) {
      await client.del(keys);
    }
  } catch (error) {
    logger.error('Cache pattern delete error:', error);
  }
}

// Rate limiting helpers
async function incrementRateLimit(key, window = 60, limit = 100) {
  try {
    const current = await client.incr(key);
    if (current === 1) {
      await client.expire(key, window);
    }
    return {
      current,
      remaining: Math.max(0, limit - current),
      resetTime: Date.now() + (window * 1000)
    };
  } catch (error) {
    logger.error('Rate limit increment error:', error);
    return { current: 0, remaining: limit, resetTime: Date.now() + (window * 1000) };
  }
}

// Session helpers
async function setSession(sessionId, data, ttl = 86400) { // 24 hours
  try {
    await setCache(`session:${sessionId}`, data, ttl);
  } catch (error) {
    logger.error('Session set error:', error);
  }
}

async function getSession(sessionId) {
  try {
    return await getCache(`session:${sessionId}`);
  } catch (error) {
    logger.error('Session get error:', error);
    return null;
  }
}

async function deleteSession(sessionId) {
  try {
    await deleteCache(`session:${sessionId}`);
  } catch (error) {
    logger.error('Session delete error:', error);
  }
}

module.exports = {
  initializeRedis,
  getClient,
  getPublisher,
  getSubscriber,
  healthCheck,
  close,
  setCache,
  getCache,
  deleteCache,
  deleteCachePattern,
  incrementRateLimit,
  setSession,
  getSession,
  deleteSession
};
