import winston from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import { Request } from 'express';

// Define log levels
const levels = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3
};

// Define colors for console output
const colors = {
  error: 'red',
  warn: 'yellow',
  info: 'green',
  debug: 'blue'
};

winston.addColors(colors);

// Define log format
const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.json()
);

// Console format for development
const consoleFormat = winston.format.combine(
  winston.format.colorize({ all: true }),
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    let msg = `${timestamp} [${level}]: ${message}`;
    if (Object.keys(meta).length > 0) {
      msg += ` ${JSON.stringify(meta)}`;
    }
    return msg;
  })
);

// Create transports
const transports: winston.transport[] = [];

// Console transport (development)
if (process.env.NODE_ENV !== 'production') {
  transports.push(
    new winston.transports.Console({
      format: consoleFormat,
      level: 'debug'
    })
  );
}

// File transports (production)
if (process.env.NODE_ENV === 'production') {
  // General log file
  transports.push(
    new DailyRotateFile({
      filename: 'logs/leadforge-%DATE%.log',
      datePattern: 'YYYY-MM-DD',
      maxSize: '100m',
      maxFiles: '30d',
      format: logFormat,
      level: 'info'
    })
  );

  // Error log file
  transports.push(
    new DailyRotateFile({
      filename: 'logs/leadforge-error-%DATE%.log',
      datePattern: 'YYYY-MM-DD',
      maxSize: '100m',
      maxFiles: '90d',
      format: logFormat,
      level: 'error'
    })
  );
}

// Create logger interface
interface Logger extends winston.Logger {
  request: (req: Request, message?: string) => void;
  api: (req: Request, res: { statusCode: number }, responseTime: number) => void;
  connector: (connectorName: string, action: string, success: boolean, metadata?: Record<string, any>) => void;
  business: (event: string, data?: Record<string, any>) => void;
  security: (event: string, details?: Record<string, any>) => void;
  job: (jobType: string, jobId: string, status: string, metadata?: Record<string, any>) => void;
}

// Create logger
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  levels,
  format: logFormat,
  transports,
  exitOnError: false
}) as Logger;

// Add request logging helper
logger.request = (req: Request, message: string = 'Request processed'): void => {
  logger.info(message, {
    method: req.method,
    url: req.originalUrl,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    userId: (req as any).user?.id,
    requestId: req.headers['x-request-id']
  });
};

// Add API logging helper
logger.api = (req: Request, res: { statusCode: number }, responseTime: number): void => {
  logger.info('API Request', {
    method: req.method,
    url: req.originalUrl,
    statusCode: res.statusCode,
    responseTime: `${responseTime}ms`,
    ip: req.ip,
    userId: (req as any).user?.id,
    requestId: req.headers['x-request-id']
  });
};

// Add connector logging helper
logger.connector = (
  connectorName: string, 
  action: string, 
  success: boolean, 
  metadata: Record<string, any> = {}
): void => {
  logger.info('Connector Action', {
    connector: connectorName,
    action,
    success,
    ...metadata
  });
};

// Add business logic logging
logger.business = (event: string, data: Record<string, any> = {}): void => {
  logger.info('Business Event', {
    event,
    ...data
  });
};

// Add security logging
logger.security = (event: string, details: Record<string, any> = {}): void => {
  logger.warn('Security Event', {
    event,
    timestamp: new Date().toISOString(),
    ...details
  });
};

// Add job logging
logger.job = (
  jobType: string, 
  jobId: string, 
  status: string, 
  metadata: Record<string, any> = {}
): void => {
  logger.info('Job Update', {
    jobType,
    jobId,
    status,
    ...metadata
  });
};

export default logger;
export { Logger };
