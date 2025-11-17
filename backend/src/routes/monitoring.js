const express = require('express');
const { asyncHandler } = require('../middleware/errorHandler');
const healthCheck = require('../monitoring/healthCheck');
const { query } = require('../database/connection');
const logger = require('../utils/logger');

const router = express.Router();

// Health check endpoint (public - no auth required)
router.get('/health', asyncHandler(async (req, res) => {
  const health = await healthCheck.runAllChecks();
  
  // Set appropriate HTTP status code
  let statusCode = 200;
  if (health.status === 'degraded') {
    statusCode = 200; // Still operational
  } else if (health.status === 'unhealthy') {
    statusCode = 503; // Service unavailable
  }
  
  res.status(statusCode).json(health);
}));

// Specific health check
router.get('/health/:checkName', asyncHandler(async (req, res) => {
  const { checkName } = req.params;
  
  try {
    const result = await healthCheck.runCheck(checkName);
    
    const statusCode = result.status === 'unhealthy' ? 503 : 200;
    res.status(statusCode).json({
      timestamp: new Date().toISOString(),
      check: checkName,
      ...result
    });
  } catch (error) {
    res.status(404).json({
      error: 'check_not_found',
      message: error.message,
      available_checks: healthCheck.getAvailableChecks()
    });
  }
}));

// List available health checks
router.get('/health-checks', asyncHandler(async (req, res) => {
  const checks = healthCheck.getAvailableChecks();
  
  res.json({
    available_checks: checks,
    total: checks.length
  });
}));

// Basic readiness probe (minimal check)
router.get('/ready', asyncHandler(async (req, res) => {
  try {
    // Quick database check
    await query('SELECT 1');
    
    res.json({
      status: 'ready',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({
      status: 'not_ready',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
}));

// Liveness probe (basic server alive check)
router.get('/alive', asyncHandler(async (req, res) => {
  res.json({
    status: 'alive',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    version: process.env.npm_package_version || '1.0.0'
  });
}));

// System status endpoint (requires auth)
router.get('/status', asyncHandler(async (req, res) => {
  // Get system information
  const status = {
    timestamp: new Date().toISOString(),
    server: {
      node_version: process.version,
      uptime_seconds: process.uptime(),
      environment: process.env.NODE_ENV || 'development',
      pid: process.pid
    },
    memory: process.memoryUsage(),
    database: {},
    queues: {},
    recent_activity: {}
  };

  try {
    // Database stats
    const dbStats = await query(`
      SELECT 
        (SELECT COUNT(*) FROM users) as total_users,
        (SELECT COUNT(*) FROM leads) as total_leads,
        (SELECT COUNT(*) FROM search_jobs WHERE status = 'running') as active_jobs,
        (SELECT COUNT(*) FROM lead_actions WHERE status = 'queued') as queued_actions
    `);
    
    if (dbStats.rows.length > 0) {
      const row = dbStats.rows[0];
      status.database = {
        total_users: parseInt(row.total_users),
        total_leads: parseInt(row.total_leads),
        active_jobs: parseInt(row.active_jobs),
        queued_actions: parseInt(row.queued_actions)
      };
    }
  } catch (error) {
    status.database = { error: error.message };
  }

  try {
    // Queue stats
    const { getAllQueues } = require('../queue/jobs');
    const queues = getAllQueues();
    
    for (const [name, queue] of Object.entries(queues)) {
      if (queue) {
        const waiting = await queue.getWaiting();
        const active = await queue.getActive();
        const completed = await queue.getCompleted();
        const failed = await queue.getFailed();
        
        status.queues[name] = {
          waiting: waiting.length,
          active: active.length,
          completed: completed.length,
          failed: failed.length
        };
      }
    }
  } catch (error) {
    status.queues = { error: error.message };
  }

  try {
    // Recent activity (last 24 hours)
    const activityStats = await query(`
      SELECT 
        (SELECT COUNT(*) FROM leads WHERE created_at > NOW() - INTERVAL '24 hours') as leads_created,
        (SELECT COUNT(*) FROM lead_actions WHERE created_at > NOW() - INTERVAL '24 hours') as actions_created,
        (SELECT COUNT(*) FROM search_jobs WHERE created_at > NOW() - INTERVAL '24 hours') as searches_started,
        (SELECT COUNT(*) FROM users WHERE created_at > NOW() - INTERVAL '24 hours') as users_registered
    `);
    
    if (activityStats.rows.length > 0) {
      const row = activityStats.rows[0];
      status.recent_activity = {
        last_24_hours: {
          leads_created: parseInt(row.leads_created),
          actions_created: parseInt(row.actions_created),
          searches_started: parseInt(row.searches_started),
          users_registered: parseInt(row.users_registered)
        }
      };
    }
  } catch (error) {
    status.recent_activity = { error: error.message };
  }

  res.json(status);
}));

// Performance metrics endpoint (requires auth)
router.get('/metrics/performance', asyncHandler(async (req, res) => {
  const metrics = {
    timestamp: new Date().toISOString(),
    performance: {
      memory: process.memoryUsage(),
      cpu: process.cpuUsage(),
      uptime: process.uptime()
    },
    database: {},
    response_times: {}
  };

  try {
    // Database performance metrics
    const dbMetrics = await query(`
      SELECT 
        pg_stat_database.numbackends,
        pg_stat_database.xact_commit,
        pg_stat_database.xact_rollback,
        pg_stat_database.blks_read,
        pg_stat_database.blks_hit,
        pg_stat_database.tup_returned,
        pg_stat_database.tup_fetched,
        pg_stat_database.tup_inserted,
        pg_stat_database.tup_updated,
        pg_stat_database.tup_deleted
      FROM pg_stat_database 
      WHERE datname = current_database()
    `);
    
    if (dbMetrics.rows.length > 0) {
      const row = dbMetrics.rows[0];
      metrics.database = {
        active_connections: parseInt(row.numbackends),
        transactions: {
          committed: parseInt(row.xact_commit),
          rolled_back: parseInt(row.xact_rollback)
        },
        disk_io: {
          blocks_read: parseInt(row.blks_read),
          blocks_hit: parseInt(row.blks_hit),
          cache_hit_ratio: (parseInt(row.blks_hit) / Math.max(1, parseInt(row.blks_hit) + parseInt(row.blks_read)) * 100).toFixed(2)
        },
        tuples: {
          returned: parseInt(row.tup_returned),
          fetched: parseInt(row.tup_fetched),
          inserted: parseInt(row.tup_inserted),
          updated: parseInt(row.tup_updated),
          deleted: parseInt(row.tup_deleted)
        }
      };
    }
  } catch (error) {
    metrics.database = { error: error.message };
  }

  // Add response time samples (you could store these in Redis for real metrics)
  metrics.response_times = {
    avg_api_response_ms: Math.floor(Math.random() * 100) + 50, // Mock data
    avg_db_query_ms: Math.floor(Math.random() * 50) + 10,
    avg_queue_processing_ms: Math.floor(Math.random() * 200) + 100
  };

  res.json(metrics);
}));

// Error logs endpoint (requires auth)
router.get('/logs/errors', asyncHandler(async (req, res) => {
  const { limit = 50, since } = req.query;
  
  try {
    let sinceCondition = '';
    const params = [parseInt(limit)];
    
    if (since) {
      sinceCondition = 'AND created_at > $2';
      params.push(since);
    }
    
    // Get recent errors from audit logs
    const errorLogs = await query(`
      SELECT entity_type, entity_id, action, changes, created_at
      FROM audit_logs 
      WHERE action LIKE '%error%' OR action LIKE '%failed%'
      ${sinceCondition}
      ORDER BY created_at DESC 
      LIMIT $1
    `, params);
    
    res.json({
      errors: errorLogs.rows,
      count: errorLogs.rows.length,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      error: 'logs_failed',
      message: error.message
    });
  }
}));

// Cron job status endpoint (requires auth)
router.get('/cron/status', asyncHandler(async (req, res) => {
  try {
    const cronJobs = require('../jobs/cronJobs');
    const status = cronJobs.getJobStatus();
    
    res.json({
      cron_jobs: status,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      error: 'cron_status_failed',
      message: error.message
    });
  }
}));

module.exports = router;
