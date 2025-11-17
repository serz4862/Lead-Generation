const promClient = require('prom-client');
const logger = require('../utils/logger');

// Create a Registry to register the metrics
const register = new promClient.Registry();

// Add default metrics
promClient.collectDefaultMetrics({
  register,
  prefix: 'leadforge_'
});

// Custom metrics
const httpRequestTotal = new promClient.Counter({
  name: 'leadforge_http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

const httpRequestDuration = new promClient.Histogram({
  name: 'leadforge_http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route'],
  buckets: [0.1, 0.3, 0.5, 0.7, 1, 3, 5, 7, 10],
  registers: [register]
});

const leadSearchJobs = new promClient.Gauge({
  name: 'leadforge_lead_search_jobs_active',
  help: 'Number of active lead search jobs',
  registers: [register]
});

const leadsFound = new promClient.Counter({
  name: 'leadforge_leads_found_total',
  help: 'Total number of leads found',
  labelNames: ['user_id', 'source'],
  registers: [register]
});

const leadEnrichments = new promClient.Counter({
  name: 'leadforge_lead_enrichments_total',
  help: 'Total number of lead enrichments performed',
  labelNames: ['user_id', 'provider'],
  registers: [register]
});

const emailsSent = new promClient.Counter({
  name: 'leadforge_emails_sent_total',
  help: 'Total number of emails sent',
  labelNames: ['user_id', 'status'],
  registers: [register]
});

const databaseConnections = new promClient.Gauge({
  name: 'leadforge_database_connections_active',
  help: 'Number of active database connections',
  registers: [register]
});

const redisConnections = new promClient.Gauge({
  name: 'leadforge_redis_connections_active',
  help: 'Number of active Redis connections',
  registers: [register]
});

const queueJobs = new promClient.Gauge({
  name: 'leadforge_queue_jobs_total',
  help: 'Number of jobs in queue',
  labelNames: ['queue', 'status'],
  registers: [register]
});

const apiCallsTotal = new promClient.Counter({
  name: 'leadforge_api_calls_total',
  help: 'Total API calls to external services',
  labelNames: ['service', 'status'],
  registers: [register]
});

const apiCallDuration = new promClient.Histogram({
  name: 'leadforge_api_call_duration_seconds',
  help: 'Duration of API calls to external services',
  labelNames: ['service'],
  buckets: [0.1, 0.5, 1, 2, 5, 10, 30],
  registers: [register]
});

// Initialize metrics
function initializeMetrics() {
  logger.info('Prometheus metrics initialized');
}

// Middleware to collect HTTP metrics
function collectHttpMetrics(req, res, next) {
  const start = Date.now();
  
  res.on('finish', () => {
    const duration = (Date.now() - start) / 1000;
    const route = req.route ? req.route.path : req.path;
    
    httpRequestTotal.inc({
      method: req.method,
      route,
      status_code: res.statusCode
    });
    
    httpRequestDuration.observe(
      { method: req.method, route },
      duration
    );
  });
  
  next();
}

// Helper functions to increment metrics
function incrementLeadsFound(userId, source) {
  leadsFound.inc({ user_id: userId, source });
}

function incrementEnrichments(userId, provider) {
  leadEnrichments.inc({ user_id: userId, provider });
}

function incrementEmailsSent(userId, status) {
  emailsSent.inc({ user_id: userId, status });
}

function setActiveSearchJobs(count) {
  leadSearchJobs.set(count);
}

function setDatabaseConnections(count) {
  databaseConnections.set(count);
}

function setRedisConnections(count) {
  redisConnections.set(count);
}

function setQueueJobs(queue, status, count) {
  queueJobs.set({ queue, status }, count);
}

function incrementApiCalls(service, status) {
  apiCallsTotal.inc({ service, status });
}

function observeApiCallDuration(service, duration) {
  apiCallDuration.observe({ service }, duration);
}

// Update queue metrics periodically
async function updateQueueMetrics() {
  try {
    const { getAllQueues, getQueueStats } = require('../queue/jobs');
    const queues = getAllQueues();
    
    for (const [queueName, queue] of Object.entries(queues)) {
      if (queue) {
        const stats = await getQueueStats(queueName);
        setQueueJobs(queueName, 'waiting', stats.waiting);
        setQueueJobs(queueName, 'active', stats.active);
        setQueueJobs(queueName, 'completed', stats.completed);
        setQueueJobs(queueName, 'failed', stats.failed);
        setQueueJobs(queueName, 'delayed', stats.delayed);
      }
    }
  } catch (error) {
    logger.error('Error updating queue metrics:', error);
  }
}

// Update database metrics
async function updateDatabaseMetrics() {
  try {
    const { pool } = require('../database/connection');
    const dbPool = pool();
    if (dbPool) {
      setDatabaseConnections(dbPool.totalCount);
    }
  } catch (error) {
    logger.error('Error updating database metrics:', error);
  }
}

// Start periodic metric updates
function startMetricCollection() {
  // Update queue metrics every 30 seconds
  setInterval(updateQueueMetrics, 30000);
  
  // Update database metrics every 60 seconds
  setInterval(updateDatabaseMetrics, 60000);
  
  logger.info('Metric collection started');
}

module.exports = {
  register,
  initializeMetrics,
  collectHttpMetrics,
  startMetricCollection,
  
  // Metric helpers
  incrementLeadsFound,
  incrementEnrichments,
  incrementEmailsSent,
  setActiveSearchJobs,
  setDatabaseConnections,
  setRedisConnections,
  setQueueJobs,
  incrementApiCalls,
  observeApiCallDuration,
  
  // Direct metric access
  httpRequestTotal,
  httpRequestDuration,
  leadSearchJobs,
  leadsFound,
  leadEnrichments,
  emailsSent,
  databaseConnections,
  redisConnections,
  queueJobs,
  apiCallsTotal,
  apiCallDuration
};
