import { Request, Response, NextFunction } from 'express';
import logger from '../utils/logger';

interface ErrorResponse {
  error: string;
  message: string;
  details?: any;
  timestamp: string;
  request_id: string;
  debug?: {
    stack?: string;
    name?: string;
    code?: string | number;
  };
}

interface CustomError extends Error {
  code?: string | number;
  type?: string;
  details?: any;
}

export function errorHandler(
  error: CustomError,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  // Log the error
  logger.error('API Error:', {
    error: error.message,
    stack: error.stack,
    method: req.method,
    path: req.path,
    user: (req as any).user?.id,
    ip: req.ip,
    userAgent: req.get('User-Agent')
  });

  // Default error response
  let status = 500;
  let errorResponse: ErrorResponse = {
    error: 'internal_error',
    message: 'An internal server error occurred',
    timestamp: new Date().toISOString(),
    request_id: (req.headers['x-request-id'] as string) || 'unknown'
  };

  // Handle specific error types
  if (error.name === 'ValidationError') {
    status = 400;
    errorResponse = {
      error: 'validation_error',
      message: 'Request validation failed',
      details: error.details || error.message,
      timestamp: new Date().toISOString(),
      request_id: (req.headers['x-request-id'] as string) || 'unknown'
    };
  } else if (error.name === 'UnauthorizedError') {
    status = 401;
    errorResponse = {
      error: 'unauthorized',
      message: 'Authentication required',
      timestamp: new Date().toISOString(),
      request_id: (req.headers['x-request-id'] as string) || 'unknown'
    };
  } else if (error.name === 'ForbiddenError') {
    status = 403;
    errorResponse = {
      error: 'forbidden',
      message: 'Access denied',
      timestamp: new Date().toISOString(),
      request_id: (req.headers['x-request-id'] as string) || 'unknown'
    };
  } else if (error.name === 'NotFoundError') {
    status = 404;
    errorResponse = {
      error: 'not_found',
      message: error.message || 'Resource not found',
      timestamp: new Date().toISOString(),
      request_id: (req.headers['x-request-id'] as string) || 'unknown'
    };
  } else if (error.code === '23505') { // PostgreSQL unique violation
    status = 409;
    errorResponse = {
      error: 'conflict',
      message: 'Resource already exists',
      timestamp: new Date().toISOString(),
      request_id: (req.headers['x-request-id'] as string) || 'unknown'
    };
  } else if (error.code === '23503') { // PostgreSQL foreign key violation
    status = 400;
    errorResponse = {
      error: 'invalid_reference',
      message: 'Referenced resource does not exist',
      timestamp: new Date().toISOString(),
      request_id: (req.headers['x-request-id'] as string) || 'unknown'
    };
  } else if (error.type === 'entity.parse.failed') {
    status = 400;
    errorResponse = {
      error: 'invalid_json',
      message: 'Invalid JSON in request body',
      timestamp: new Date().toISOString(),
      request_id: (req.headers['x-request-id'] as string) || 'unknown'
    };
  } else if (error.name === 'QuotaExceededError') {
    status = 402;
    errorResponse = {
      error: 'quota_exceeded',
      message: error.message,
      details: error.details,
      timestamp: new Date().toISOString(),
      request_id: (req.headers['x-request-id'] as string) || 'unknown'
    };
  } else if (error.name === 'RateLimitError') {
    status = 429;
    errorResponse = {
      error: 'rate_limit_exceeded',
      message: error.message,
      details: error.details,
      timestamp: new Date().toISOString(),
      request_id: (req.headers['x-request-id'] as string) || 'unknown'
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
      code: error.code?.toString()
    };
  }

  res.status(status).json(errorResponse);
}

// Custom error classes
export class ValidationError extends Error {
  public details?: any;

  constructor(message: string, details?: any) {
    super(message);
    this.name = 'ValidationError';
    this.details = details;
  }
}

export class UnauthorizedError extends Error {
  constructor(message: string = 'Authentication required') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends Error {
  constructor(message: string = 'Access denied') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class NotFoundError extends Error {
  constructor(message: string = 'Resource not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class QuotaExceededError extends Error {
  public quotaType: string;
  public tier: string;
  public limit: number;
  public details: any;

  constructor(quotaType: string, tier: string, limit: number) {
    super(`${quotaType} quota exceeded for ${tier} tier`);
    this.name = 'QuotaExceededError';
    this.quotaType = quotaType;
    this.tier = tier;
    this.limit = limit;
    this.details = { quotaType, tier, limit };
  }
}

export class RateLimitError extends Error {
  public limit: number;
  public window: string;
  public details: any;

  constructor(limit: number, window: string) {
    super(`Rate limit of ${limit} requests per ${window} exceeded`);
    this.name = 'RateLimitError';
    this.limit = limit;
    this.window = window;
    this.details = { limit, window };
  }
}

// Async error wrapper
export function asyncHandler<T extends Request, U extends Response>(
  fn: (req: T, res: U, next: NextFunction) => Promise<any>
) {
  return (req: T, res: U, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export default {
  errorHandler,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  QuotaExceededError,
  RateLimitError,
  asyncHandler
};
