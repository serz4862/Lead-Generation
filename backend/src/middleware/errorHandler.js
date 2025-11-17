const logger = require('../utils/logger');

function errorHandler(error, req, res, next) {
  // Log the error
  logger.error('API Error:', {
    error: error.message,
    stack: error.stack,
    method: req.method,
    path: req.path,
    user: req.user?.id,
    ip: req.ip
  });

  // Default error response
  let status = 500;
  let errorResponse = {
    error: 'internal_error',
    message: 'An internal server error occurred',
    timestamp: new Date().toISOString(),
    request_id: req.headers['x-request-id'] || 'unknown'
  };

  // Handle specific error types
  if (error.name === 'ValidationError') {
    status = 400;
    errorResponse = {
      error: 'validation_error',
      message: 'Request validation failed',
      details: error.details || error.message,
      timestamp: new Date().toISOString(),
      request_id: req.headers['x-request-id'] || 'unknown'
    };
  } else if (error.name === 'UnauthorizedError') {
    status = 401;
    errorResponse = {
      error: 'unauthorized',
      message: 'Authentication required',
      timestamp: new Date().toISOString(),
      request_id: req.headers['x-request-id'] || 'unknown'
    };
  } else if (error.name === 'ForbiddenError') {
    status = 403;
    errorResponse = {
      error: 'forbidden',
      message: 'Access denied',
      timestamp: new Date().toISOString(),
      request_id: req.headers['x-request-id'] || 'unknown'
    };
  } else if (error.name === 'NotFoundError') {
    status = 404;
    errorResponse = {
      error: 'not_found',
      message: error.message || 'Resource not found',
      timestamp: new Date().toISOString(),
      request_id: req.headers['x-request-id'] || 'unknown'
    };
  } else if (error.code === '23505') { // PostgreSQL unique violation
    status = 409;
    errorResponse = {
      error: 'conflict',
      message: 'Resource already exists',
      timestamp: new Date().toISOString(),
      request_id: req.headers['x-request-id'] || 'unknown'
    };
  } else if (error.code === '23503') { // PostgreSQL foreign key violation
    status = 400;
    errorResponse = {
      error: 'invalid_reference',
      message: 'Referenced resource does not exist',
      timestamp: new Date().toISOString(),
      request_id: req.headers['x-request-id'] || 'unknown'
    };
  } else if (error.type === 'entity.parse.failed') {
    status = 400;
    errorResponse = {
      error: 'invalid_json',
      message: 'Invalid JSON in request body',
      timestamp: new Date().toISOString(),
      request_id: req.headers['x-request-id'] || 'unknown'
    };
  }

  // Don't expose internal errors in production
  if (process.env.NODE_ENV === 'production' && status === 500) {
    errorResponse.message = 'An internal server error occurred';
    delete errorResponse.details;
  }

  // Add debug info in development
  if (process.env.NODE_ENV === 'development') {
    errorResponse.debug = {
      stack: error.stack,
      name: error.name,
      code: error.code
    };
  }

  res.status(status).json(errorResponse);
}

// Custom error classes
class ValidationError extends Error {
  constructor(message, details = null) {
    super(message);
    this.name = 'ValidationError';
    this.details = details;
  }
}

class UnauthorizedError extends Error {
  constructor(message = 'Authentication required') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

class ForbiddenError extends Error {
  constructor(message = 'Access denied') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

class NotFoundError extends Error {
  constructor(message = 'Resource not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

class QuotaExceededError extends Error {
  constructor(quotaType, tier, limit) {
    super(`${quotaType} quota exceeded for ${tier} tier`);
    this.name = 'QuotaExceededError';
    this.quotaType = quotaType;
    this.tier = tier;
    this.limit = limit;
  }
}

class RateLimitError extends Error {
  constructor(limit, window) {
    super(`Rate limit of ${limit} requests per ${window} exceeded`);
    this.name = 'RateLimitError';
    this.limit = limit;
    this.window = window;
  }
}

// Async error wrapper
function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

module.exports = {
  errorHandler,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  QuotaExceededError,
  RateLimitError,
  asyncHandler
};
