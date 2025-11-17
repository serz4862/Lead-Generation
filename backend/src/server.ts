import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

import { initializeDatabase } from './database/connection';
import { initializeRedis } from './queue/redis';
import { initializeMetrics } from './monitoring/metrics';
import logger from './utils/logger';
import { errorHandler } from './middleware/errorHandler';
import { authenticate } from './middleware/auth';

// Route imports
import authRoutes from './routes/auth';
import leadRoutes from './routes/leads';
import searchRoutes from './routes/search';
import actionRoutes from './routes/actions';
import webhookRoutes from './routes/webhooks';
import exportRoutes from './routes/exports';
import integrationRoutes from './routes/integrations';
import subscriptionRoutes from './routes/subscription';
import outreachRoutes from './routes/outreach';
import billingRoutes from './routes/billing';
import complianceRoutes from './routes/compliance';
import monitoringRoutes from './routes/monitoring';

const app = express();
const PORT: number = parseInt(process.env.PORT || '3000', 10);

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN || process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true
}));
app.use(compression());

// Rate limiting
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10), // 1 minute
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100', 10),
  message: {
    error: 'rate_limit_exceeded',
    message: 'Too many requests from this IP'
  },
  standardHeaders: true,
  legacyHeaders: false
});

app.use('/api', limiter);

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  logger.info(`${req.method} ${req.path}`, {
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    requestId: req.headers['x-request-id']
  });
  next();
});

// Health check endpoint
app.get('/health', (req: Request, res: Response) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    environment: process.env.NODE_ENV || 'development'
  });
});

// API routes with authentication middleware
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/leads', authenticate, leadRoutes);
app.use('/api/v1/lead-search', authenticate, searchRoutes);
app.use('/api/v1/leads/:leadId/actions', authenticate, actionRoutes);
app.use('/api/v1/webhooks', authenticate, webhookRoutes);
app.use('/api/v1/batch', authenticate, exportRoutes);
app.use('/api/v1/integrations', authenticate, integrationRoutes);
app.use('/api/v1/subscription', authenticate, subscriptionRoutes);
app.use('/api/v1/outreach', authenticate, outreachRoutes);

// Public and semi-public routes
app.use('/api/v1/billing', billingRoutes); // Billing has its own auth logic
app.use('/api/v1/compliance', complianceRoutes); // Some compliance routes are public
app.use('/api/v1/monitoring', monitoringRoutes); // Health checks are public

// Public routes (no auth required)
app.use('/unsubscribe', complianceRoutes);
app.use('/track', complianceRoutes);
app.use('/ready', monitoringRoutes);
app.use('/alive', monitoringRoutes);

// Metrics endpoint (for Prometheus)
app.get('/metrics', async (req: Request, res: Response) => {
  try {
    const metricsModule = await import('./monitoring/metrics');
    res.set('Content-Type', metricsModule.register.contentType);
    const metrics = await metricsModule.register.metrics();
    res.end(metrics);
  } catch (error) {
    logger.error('Error serving metrics:', error);
    res.status(500).json({ error: 'Failed to retrieve metrics' });
  }
});

// Error handling middleware
app.use(errorHandler);

// 404 handler
app.use('*', (req: Request, res: Response) => {
  res.status(404).json({
    error: 'not_found',
    message: 'Endpoint not found',
    timestamp: new Date().toISOString(),
    path: req.originalUrl
  });
});

// Graceful shutdown handlers
const gracefulShutdown = (signal: string) => {
  logger.info(`${signal} received, shutting down gracefully`);
  process.exit(0);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Unhandled promise rejection handler
process.on('unhandledRejection', (reason: unknown, promise: Promise<any>) => {
  logger.error('Unhandled Rejection at:', { promise, reason });
  process.exit(1);
});

// Uncaught exception handler
process.on('uncaughtException', (error: Error) => {
  logger.error('Uncaught Exception:', error);
  process.exit(1);
});

// Start server function
async function startServer(): Promise<void> {
  try {
    logger.info('Starting LeadForge API server...');

    // Initialize database
    await initializeDatabase();
    logger.info('✅ Database initialized');

    // Initialize Redis
    await initializeRedis();
    logger.info('✅ Redis initialized');

    // Initialize metrics
    initializeMetrics();
    logger.info('✅ Metrics initialized');

    // Start job processors
    const jobProcessors = await import('./jobs/processors');
    logger.info('✅ Job processors started');

    // Start cron jobs
    const cronJobs = await import('./jobs/cronJobs');
    cronJobs.start();
    logger.info('✅ Cron jobs started');

    // Start HTTP server
    const server = app.listen(PORT, () => {
      logger.info(`🚀 LeadForge API server running on port ${PORT}`);
      logger.info(`📝 Environment: ${process.env.NODE_ENV || 'development'}`);
      logger.info(`🌐 CORS Origin: ${process.env.CORS_ORIGIN || 'http://localhost:5173'}`);
      logger.info(`📊 Health Check: http://localhost:${PORT}/health`);
      logger.info(`📈 Metrics: http://localhost:${PORT}/metrics`);
    });

    // Handle server errors
    server.on('error', (error: NodeJS.ErrnoException) => {
      if (error.syscall !== 'listen') {
        throw error;
      }

      const bind = typeof PORT === 'string' ? 'Pipe ' + PORT : 'Port ' + PORT;

      switch (error.code) {
        case 'EACCES':
          logger.error(`${bind} requires elevated privileges`);
          process.exit(1);
          break;
        case 'EADDRINUSE':
          logger.error(`${bind} is already in use`);
          process.exit(1);
          break;
        default:
          throw error;
      }
    });

    return Promise.resolve();
  } catch (error) {
    logger.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

// Start server if this file is run directly
if (require.main === module) {
  startServer().catch((error) => {
    logger.error('Fatal error during server startup:', error);
    process.exit(1);
  });
}

export default app;
export { startServer };
