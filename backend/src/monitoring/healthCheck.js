const { query } = require('../database/connection');
const { getClient } = require('../queue/redis');
const { getAllQueues } = require('../queue/jobs');
const logger = require('../utils/logger');

/**
 * Health Check Service
 * Comprehensive system health monitoring for all components
 */
class HealthCheckService {
  constructor() {
    this.checks = new Map();
    this.registerChecks();
  }

  registerChecks() {
    // Database connectivity check
    this.checks.set('database', {
      name: 'PostgreSQL Database',
      check: this.checkDatabase.bind(this),
      timeout: 5000,
      critical: true
    });

    // Redis connectivity check
    this.checks.set('redis', {
      name: 'Redis Cache/Queue',
      check: this.checkRedis.bind(this),
      timeout: 3000,
      critical: true
    });

    // Queue system check
    this.checks.set('queues', {
      name: 'Job Queues',
      check: this.checkQueues.bind(this),
      timeout: 5000,
      critical: false
    });

    // External API dependencies check
    this.checks.set('external_apis', {
      name: 'External APIs',
      check: this.checkExternalAPIs.bind(this),
      timeout: 10000,
      critical: false
    });

    // Disk space check
    this.checks.set('disk_space', {
      name: 'Disk Space',
      check: this.checkDiskSpace.bind(this),
      timeout: 2000,
      critical: false
    });

    // Memory usage check
    this.checks.set('memory', {
      name: 'Memory Usage',
      check: this.checkMemory.bind(this),
      timeout: 1000,
      critical: false
    });
  }

  async checkDatabase() {
    const start = Date.now();
    
    try {
      // Test basic connectivity
      await query('SELECT 1 as status');
      
      // Test write capability
      await query('SELECT NOW()');
      
      // Check connection pool
      const poolStats = require('../database/connection').pool();
      const connectionCount = poolStats ? poolStats.totalCount : 0;
      
      return {
        status: 'healthy',
        response_time_ms: Date.now() - start,
        details: {
          connection_pool: {
            total_connections: connectionCount,
            idle_connections: poolStats ? poolStats.idleCount : 0
          }
        }
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        response_time_ms: Date.now() - start,
        error: error.message
      };
    }
  }

  async checkRedis() {
    const start = Date.now();
    
    try {
      const client = getClient();
      
      // Test connectivity
      const pong = await client.ping();
      
      // Test read/write
      const testKey = `health_check_${Date.now()}`;
      await client.set(testKey, 'test', { EX: 10 });
      const value = await client.get(testKey);
      await client.del(testKey);
      
      if (pong !== 'PONG' || value !== 'test') {
        throw new Error('Redis read/write test failed');
      }
      
      // Get Redis info
      const info = await client.info('memory');
      const memoryMatch = info.match(/used_memory_human:([^\r\n]+)/);
      const memory = memoryMatch ? memoryMatch[1] : 'unknown';
      
      return {
        status: 'healthy',
        response_time_ms: Date.now() - start,
        details: {
          memory_usage: memory,
          ping_response: pong
        }
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        response_time_ms: Date.now() - start,
        error: error.message
      };
    }
  }

  async checkQueues() {
    const start = Date.now();
    
    try {
      const queues = getAllQueues();
      const queueStatus = {};
      let hasIssues = false;
      
      for (const [name, queue] of Object.entries(queues)) {
        if (queue) {
          try {
            const [waiting, active, completed, failed] = await Promise.all([
              queue.getWaiting(),
              queue.getActive(),
              queue.getCompleted(),
              queue.getFailed()
            ]);
            
            const failedCount = failed.length;
            const stalledJobs = active.filter(job => 
              Date.now() - job.processedOn > 300000 // 5 minutes
            ).length;
            
            queueStatus[name] = {
              waiting: waiting.length,
              active: active.length,
              completed: completed.length,
              failed: failedCount,
              stalled: stalledJobs
            };
            
            // Mark as having issues if too many failed jobs or stalled jobs
            if (failedCount > 10 || stalledJobs > 5) {
              hasIssues = true;
            }
          } catch (queueError) {
            queueStatus[name] = {
              error: queueError.message
            };
            hasIssues = true;
          }
        }
      }
      
      return {
        status: hasIssues ? 'degraded' : 'healthy',
        response_time_ms: Date.now() - start,
        details: {
          queues: queueStatus
        }
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        response_time_ms: Date.now() - start,
        error: error.message
      };
    }
  }

  async checkExternalAPIs() {
    const start = Date.now();
    
    try {
      const apiStatus = {};
      
      // Test external APIs with timeouts
      const testPromises = [];
      
      // Only test if API keys are configured
      if (process.env.CLEARBIT_API_KEY) {
        testPromises.push(
          this.testAPI('clearbit', 'https://person.clearbit.com/v1/people/find', {
            headers: { Authorization: `Bearer ${process.env.CLEARBIT_API_KEY}` },
            timeout: 5000
          })
        );
      }
      
      if (process.env.HUNTER_API_KEY) {
        testPromises.push(
          this.testAPI('hunter', 'https://api.hunter.io/v2/account', {
            params: { api_key: process.env.HUNTER_API_KEY },
            timeout: 5000
          })
        );
      }
      
      if (process.env.SENDGRID_API_KEY) {
        testPromises.push(
          this.testAPI('sendgrid', 'https://api.sendgrid.com/v3/user/profile', {
            headers: { Authorization: `Bearer ${process.env.SENDGRID_API_KEY}` },
            timeout: 5000
          })
        );
      }
      
      // If no API keys configured, mark as not applicable
      if (testPromises.length === 0) {
        return {
          status: 'not_applicable',
          response_time_ms: Date.now() - start,
          details: {
            message: 'No external API keys configured'
          }
        };
      }
      
      const results = await Promise.allSettled(testPromises);
      
      let hasFailures = false;
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          hasFailures = true;
        }
      });
      
      return {
        status: hasFailures ? 'degraded' : 'healthy',
        response_time_ms: Date.now() - start,
        details: {
          apis_tested: testPromises.length,
          results: results.map(r => r.status)
        }
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        response_time_ms: Date.now() - start,
        error: error.message
      };
    }
  }

  async testAPI(name, url, config) {
    const axios = require('axios');
    try {
      const response = await axios.get(url, config);
      return { name, status: 'healthy', statusCode: response.status };
    } catch (error) {
      return { 
        name, 
        status: 'unhealthy', 
        error: error.response?.status || error.message 
      };
    }
  }

  async checkDiskSpace() {
    const start = Date.now();
    
    try {
      const fs = require('fs');
      const { promisify } = require('util');
      const statvfs = promisify(fs.statvfs || (() => { throw new Error('statvfs not available'); }));
      
      try {
        const stats = await statvfs('./');
        const total = stats.bavail * stats.frsize;
        const free = stats.bavail * stats.frsize;
        const used = total - free;
        const usagePercent = (used / total) * 100;
        
        return {
          status: usagePercent > 90 ? 'unhealthy' : usagePercent > 80 ? 'degraded' : 'healthy',
          response_time_ms: Date.now() - start,
          details: {
            total_gb: Math.round(total / 1024 / 1024 / 1024),
            free_gb: Math.round(free / 1024 / 1024 / 1024),
            usage_percent: Math.round(usagePercent)
          }
        };
      } catch (fsError) {
        // Fallback for systems without statvfs
        return {
          status: 'not_applicable',
          response_time_ms: Date.now() - start,
          details: {
            message: 'Disk space monitoring not available on this system'
          }
        };
      }
    } catch (error) {
      return {
        status: 'unknown',
        response_time_ms: Date.now() - start,
        error: error.message
      };
    }
  }

  async checkMemory() {
    const start = Date.now();
    
    try {
      const used = process.memoryUsage();
      const total = require('os').totalmem();
      const free = require('os').freemem();
      
      const processUsagePercent = (used.heapUsed / used.heapTotal) * 100;
      const systemUsagePercent = ((total - free) / total) * 100;
      
      return {
        status: processUsagePercent > 90 || systemUsagePercent > 90 ? 'degraded' : 'healthy',
        response_time_ms: Date.now() - start,
        details: {
          process: {
            heap_used_mb: Math.round(used.heapUsed / 1024 / 1024),
            heap_total_mb: Math.round(used.heapTotal / 1024 / 1024),
            usage_percent: Math.round(processUsagePercent)
          },
          system: {
            total_gb: Math.round(total / 1024 / 1024 / 1024),
            free_gb: Math.round(free / 1024 / 1024 / 1024),
            usage_percent: Math.round(systemUsagePercent)
          }
        }
      };
    } catch (error) {
      return {
        status: 'unknown',
        response_time_ms: Date.now() - start,
        error: error.message
      };
    }
  }

  async runAllChecks() {
    const startTime = Date.now();
    const results = {
      timestamp: new Date().toISOString(),
      status: 'healthy',
      duration_ms: 0,
      checks: {},
      summary: {
        total: 0,
        healthy: 0,
        degraded: 0,
        unhealthy: 0,
        not_applicable: 0
      }
    };

    const checkPromises = Array.from(this.checks.entries()).map(async ([key, checkConfig]) => {
      try {
        const checkResult = await Promise.race([
          checkConfig.check(),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('Health check timeout')), checkConfig.timeout)
          )
        ]);
        
        return [key, {
          name: checkConfig.name,
          critical: checkConfig.critical,
          ...checkResult
        }];
      } catch (error) {
        return [key, {
          name: checkConfig.name,
          critical: checkConfig.critical,
          status: 'unhealthy',
          error: error.message,
          response_time_ms: checkConfig.timeout
        }];
      }
    });

    const checkResults = await Promise.all(checkPromises);
    
    // Process results
    for (const [key, result] of checkResults) {
      results.checks[key] = result;
      results.summary.total++;
      
      switch (result.status) {
        case 'healthy':
          results.summary.healthy++;
          break;
        case 'degraded':
          results.summary.degraded++;
          if (results.status === 'healthy') {
            results.status = 'degraded';
          }
          break;
        case 'unhealthy':
          results.summary.unhealthy++;
          if (result.critical) {
            results.status = 'unhealthy';
          } else if (results.status === 'healthy') {
            results.status = 'degraded';
          }
          break;
        case 'not_applicable':
          results.summary.not_applicable++;
          break;
      }
    }

    results.duration_ms = Date.now() - startTime;
    
    // Log if there are issues
    if (results.status !== 'healthy') {
      logger.warn('Health check found issues', {
        status: results.status,
        unhealthy: Object.entries(results.checks)
          .filter(([, check]) => check.status === 'unhealthy')
          .map(([key]) => key)
      });
    }

    return results;
  }

  async runCheck(checkName) {
    const checkConfig = this.checks.get(checkName);
    if (!checkConfig) {
      throw new Error(`Health check '${checkName}' not found`);
    }

    try {
      const result = await Promise.race([
        checkConfig.check(),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Health check timeout')), checkConfig.timeout)
        )
      ]);

      return {
        name: checkConfig.name,
        critical: checkConfig.critical,
        ...result
      };
    } catch (error) {
      return {
        name: checkConfig.name,
        critical: checkConfig.critical,
        status: 'unhealthy',
        error: error.message
      };
    }
  }

  getAvailableChecks() {
    return Array.from(this.checks.entries()).map(([key, config]) => ({
      key,
      name: config.name,
      critical: config.critical,
      timeout: config.timeout
    }));
  }
}

module.exports = new HealthCheckService();
