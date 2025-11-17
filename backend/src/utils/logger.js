const winston = require('winston');
const DailyRotateFile = require('winston-daily-rotate-file');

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
const transports = [];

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

// Create logger
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  levels,
  format: logFormat,
  transports,
  exitOnError: false
});

// Add request logging helper
logger.request = (req, message = 'Request processed') => {
  logger.info(message, {
    method: req.method,
    url: req.originalUrl,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    userId: req.user?.id,
    requestId: req.headers['x-request-id']
  });
};

// Add API logging helper
logger.api = (req, res, responseTime) => {
  logger.info('API Request', {
    method: req.method,
    url: req.originalUrl,
    statusCode: res.statusCode,
    responseTime: `${responseTime}ms`,
    ip: req.ip,
    userId: req.user?.id,
    requestId: req.headers['x-request-id']
  });
};

// Add connector logging helper
logger.connector = (connectorName, action, success, metadata = {}) => {
  logger.info('Connector Action', {
    connector: connectorName,
    action,
    success,
    ...metadata
  });
};

// Add business logic logging
logger.business = (event, data = {}) => {
  logger.info('Business Event', {
    event,
    ...data
  });
};

// Add security logging
logger.security = (event, details = {}) => {
  logger.warn('Security Event', {
    event,
    timestamp: new Date().toISOString(),
    ...details
  });
};

// Add job logging
logger.job = (jobType, jobId, status, metadata = {}) => {
  logger.info('Job Update', {
    jobType,
    jobId,
    status,
    ...metadata
  });
};

module.exports = logger;
