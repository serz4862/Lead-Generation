const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const { initializeDatabase } = require('./database/connection');
const { initializeRedis } = require('./queue/redis');
const { initializeMetrics } = require('./monitoring/metrics');
const logger = require('./utils/logger');
const errorHandler = require('./middleware/errorHandler');
const authMiddleware = require('./middleware/auth');

// Route imports
const authRoutes = require('./routes/auth');
const leadRoutes = require('./routes/leads');
const searchRoutes = require('./routes/search');
const actionRoutes = require('./routes/actions');
const webhookRoutes = require('./routes/webhooks');
const exportRoutes = require('./routes/exports');
const integrationRoutes = require('./routes/integrations');
const subscriptionRoutes = require('./routes/subscription');
const outreachRoutes = require('./routes/outreach');
const billingRoutes = require('./routes/billing');
const complianceRoutes = require('./routes/compliance');
const monitoringRoutes = require('./routes/monitoring');

const app = express();
const PORT = process.env.PORT || 3000;

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3001',
  credentials: true
}));
app.use(compression());

// Rate limiting
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000, // 1 minute
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,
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

// Request logging
app.use((req, res, next) => {
  logger.info(`${req.method} ${req.path}`, {
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    requestId: req.headers['x-request-id']
  });
  next();
});

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0'
  });
});

// API routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/leads', authMiddleware, leadRoutes);
app.use('/api/v1/lead-search', authMiddleware, searchRoutes);
app.use('/api/v1/leads/:leadId/actions', authMiddleware, actionRoutes);
app.use('/api/v1/webhooks', authMiddleware, webhookRoutes);
app.use('/api/v1/batch', authMiddleware, exportRoutes);
app.use('/api/v1/integrations', authMiddleware, integrationRoutes);
app.use('/api/v1/subscription', authMiddleware, subscriptionRoutes);
app.use('/api/v1/outreach', authMiddleware, outreachRoutes);
app.use('/api/v1/billing', authMiddleware, billingRoutes);
app.use('/api/v1/compliance', authMiddleware, complianceRoutes);
app.use('/api/v1/monitoring', authMiddleware, monitoringRoutes);

// Public routes (no auth required)
app.use('/api/v1/billing/webhook', billingRoutes);
app.use('/unsubscribe', complianceRoutes);
app.use('/track', complianceRoutes);
app.use('/health', monitoringRoutes);
app.use('/ready', monitoringRoutes);
app.use('/alive', monitoringRoutes);

// Metrics endpoint (for Prometheus)
app.get('/metrics', async (req, res) => {
  const metrics = require('./monitoring/metrics');
  res.set('Content-Type', metrics.register.contentType);
  res.end(await metrics.register.metrics());
});

// Error handling
app.use(errorHandler);

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    error: 'not_found',
    message: 'Endpoint not found',
    timestamp: new Date().toISOString()
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down gracefully');
  process.exit(0);
});

// Start server
async function startServer() {
  try {
    // Initialize database
    await initializeDatabase();
    logger.info('Database initialized');

    // Initialize Redis
    await initializeRedis();
    logger.info('Redis initialized');

    // Initialize metrics
    initializeMetrics();
    logger.info('Metrics initialized');

    // Start job processors
    require('./jobs/processors');
    logger.info('Job processors started');

    // Start cron jobs
    const cronJobs = require('./jobs/cronJobs');
    cronJobs.start();
    logger.info('Cron jobs started');

    // Start server
    app.listen(PORT, () => {
      logger.info(`LeadForge API server running on port ${PORT}`);
      logger.info(`Environment: ${process.env.NODE_ENV || 'development'}`);
    });
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = app;
