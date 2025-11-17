const cron = require('node-cron');
const gdprService = require('../compliance/gdprService');
const { query } = require('../database/connection');
const logger = require('../utils/logger');

/**
 * Cron Jobs for automated tasks
 * Handles data retention, cleanup, and maintenance tasks
 */
class CronJobs {
  constructor() {
    this.jobs = new Map();
  }

  start() {
    this.scheduleRetentionEnforcement();
    this.scheduleCleanupTasks();
    this.scheduleMetricsCollection();
    this.scheduleHealthChecks();
    
    logger.info('Cron jobs started');
  }

  scheduleRetentionEnforcement() {
    // Run daily at 2 AM
    const job = cron.schedule('0 2 * * *', async () => {
      try {
        logger.info('Starting scheduled data retention enforcement');
        const result = await gdprService.enforceRetentionPolicies();
        logger.info('Data retention enforcement completed', {
          deletedRecords: result.total_deleted,
          tablesProcessed: result.tables_processed.length
        });
      } catch (error) {
        logger.error('Scheduled retention enforcement failed:', error);
      }
    }, {
      scheduled: false,
      timezone: "UTC"
    });

    this.jobs.set('retention-enforcement', job);
    job.start();
    logger.info('Scheduled retention enforcement job (daily at 2 AM UTC)');
  }

  scheduleCleanupTasks() {
    // Run weekly on Sunday at 3 AM
    const job = cron.schedule('0 3 * * 0', async () => {
      try {
        logger.info('Starting scheduled cleanup tasks');
        await this.performCleanupTasks();
        logger.info('Cleanup tasks completed');
      } catch (error) {
        logger.error('Scheduled cleanup tasks failed:', error);
      }
    }, {
      scheduled: false,
      timezone: "UTC"
    });

    this.jobs.set('cleanup-tasks', job);
    job.start();
    logger.info('Scheduled cleanup tasks job (weekly on Sunday at 3 AM UTC)');
  }

  scheduleMetricsCollection() {
    // Run every hour
    const job = cron.schedule('0 * * * *', async () => {
      try {
        await this.collectMetrics();
      } catch (error) {
        logger.error('Metrics collection failed:', error);
      }
    }, {
      scheduled: false,
      timezone: "UTC"
    });

    this.jobs.set('metrics-collection', job);
    job.start();
    logger.info('Scheduled metrics collection job (hourly)');
  }

  scheduleHealthChecks() {
    // Run every 5 minutes
    const job = cron.schedule('*/5 * * * *', async () => {
      try {
        await this.performHealthChecks();
      } catch (error) {
        logger.error('Health check failed:', error);
      }
    }, {
      scheduled: false,
      timezone: "UTC"
    });

    this.jobs.set('health-checks', job);
    job.start();
    logger.info('Scheduled health checks job (every 5 minutes)');
  }

  async performCleanupTasks() {
    const results = {
      tasks: [],
      timestamp: new Date().toISOString()
    };

    // Clean up orphaned records
    const orphanedActions = await query(`
      DELETE FROM lead_actions 
      WHERE lead_id NOT IN (SELECT id FROM leads)
      RETURNING id
    `);
    results.tasks.push({
      task: 'orphaned_lead_actions',
      deleted: orphanedActions.rowCount
    });

    // Clean up old rate limit records
    const oldRateLimits = await query(`
      DELETE FROM rate_limits 
      WHERE window_start < NOW() - INTERVAL '24 hours'
      RETURNING id
    `);
    results.tasks.push({
      task: 'old_rate_limits',
      deleted: oldRateLimits.rowCount
    });

    // Clean up failed webhook deliveries older than 7 days
    const oldWebhookDeliveries = await query(`
      DELETE FROM webhook_deliveries 
      WHERE created_at < NOW() - INTERVAL '7 days'
      AND response_status != 200
      RETURNING id
    `);
    results.tasks.push({
      task: 'failed_webhook_deliveries',
      deleted: oldWebhookDeliveries.rowCount
    });

    // Clean up expired password reset tokens (if you add this feature)
    // Clean up expired email verification tokens
    
    logger.info('Cleanup tasks completed', results);
    return results;
  }

  async collectMetrics() {
    try {
      const metrics = {
        timestamp: new Date().toISOString(),
        users: {},
        leads: {},
        system: {}
      };

      // Collect user metrics
      const userStats = await query(`
        SELECT 
          subscription_tier,
          COUNT(*) as count,
          COUNT(CASE WHEN last_login_at > NOW() - INTERVAL '7 days' THEN 1 END) as active_weekly,
          COUNT(CASE WHEN created_at > NOW() - INTERVAL '24 hours' THEN 1 END) as new_today
        FROM users 
        GROUP BY subscription_tier
      `);

      metrics.users = userStats.rows.reduce((acc, row) => {
        acc[row.subscription_tier] = {
          total: parseInt(row.count),
          active_weekly: parseInt(row.active_weekly),
          new_today: parseInt(row.new_today)
        };
        return acc;
      }, {});

      // Collect lead metrics
      const leadStats = await query(`
        SELECT 
          COUNT(*) as total,
          COUNT(CASE WHEN created_at > NOW() - INTERVAL '24 hours' THEN 1 END) as new_today,
          COUNT(CASE WHEN email IS NOT NULL THEN 1 END) as with_email,
          AVG(confidence_score) as avg_confidence
        FROM leads
      `);

      if (leadStats.rows.length > 0) {
        const row = leadStats.rows[0];
        metrics.leads = {
          total: parseInt(row.total),
          new_today: parseInt(row.new_today),
          with_email: parseInt(row.with_email),
          avg_confidence: parseFloat(row.avg_confidence) || 0
        };
      }

      // Collect system metrics
      const systemStats = await query(`
        SELECT 
          (SELECT COUNT(*) FROM search_jobs WHERE status = 'running') as active_jobs,
          (SELECT COUNT(*) FROM lead_actions WHERE status = 'queued') as queued_actions,
          (SELECT COUNT(*) FROM exports WHERE status = 'processing') as processing_exports
      `);

      if (systemStats.rows.length > 0) {
        const row = systemStats.rows[0];
        metrics.system = {
          active_jobs: parseInt(row.active_jobs),
          queued_actions: parseInt(row.queued_actions),
          processing_exports: parseInt(row.processing_exports)
        };
      }

      // Store metrics in a simple way (you could use a time-series DB for production)
      logger.info('Metrics collected', metrics);

    } catch (error) {
      logger.error('Metrics collection error:', error);
    }
  }

  async performHealthChecks() {
    const health = {
      timestamp: new Date().toISOString(),
      checks: {}
    };

    try {
      // Database health check
      const dbStart = Date.now();
      await query('SELECT 1');
      health.checks.database = {
        status: 'healthy',
        response_time: Date.now() - dbStart
      };
    } catch (error) {
      health.checks.database = {
        status: 'unhealthy',
        error: error.message
      };
    }

    try {
      // Redis health check
      const { getClient } = require('../queue/redis');
      const redisClient = getClient();
      const redisStart = Date.now();
      await redisClient.ping();
      health.checks.redis = {
        status: 'healthy',
        response_time: Date.now() - redisStart
      };
    } catch (error) {
      health.checks.redis = {
        status: 'unhealthy',
        error: error.message
      };
    }

    // Queue health check
    try {
      const { getAllQueues } = require('../queue/jobs');
      const queues = getAllQueues();
      health.checks.queues = {};
      
      for (const [name, queue] of Object.entries(queues)) {
        if (queue) {
          const waiting = await queue.getWaiting();
          const active = await queue.getActive();
          const failed = await queue.getFailed();
          
          health.checks.queues[name] = {
            status: 'healthy',
            waiting: waiting.length,
            active: active.length,
            failed: failed.length
          };
        }
      }
    } catch (error) {
      health.checks.queues = {
        status: 'unhealthy',
        error: error.message
      };
    }

    // Log health status (only log if there are issues)
    const unhealthyChecks = Object.entries(health.checks).filter(([, check]) => 
      check.status === 'unhealthy'
    );

    if (unhealthyChecks.length > 0) {
      logger.warn('Health check found issues', {
        unhealthy: unhealthyChecks.map(([name]) => name),
        details: health
      });
    }
  }

  stop() {
    for (const [name, job] of this.jobs.entries()) {
      job.stop();
      logger.info(`Stopped cron job: ${name}`);
    }
    this.jobs.clear();
    logger.info('All cron jobs stopped');
  }

  getJobStatus() {
    const status = {};
    for (const [name, job] of this.jobs.entries()) {
      status[name] = {
        running: job.running || false,
        scheduled: job.scheduled || false
      };
    }
    return status;
  }
}

// Export singleton
const cronJobs = new CronJobs();

module.exports = cronJobs;
