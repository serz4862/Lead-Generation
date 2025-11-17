const Queue = require('bull');
const { getClient } = require('./redis');
const logger = require('../utils/logger');

// Job queues
let leadSearchQueue;
let enrichmentQueue;
let verificationQueue;
let outreachQueue;
let exportQueue;

// Initialize job queues
function initializeQueues() {
  const redisConfig = {
    redis: {
      port: process.env.REDIS_PORT || 6379,
      host: process.env.REDIS_HOST || 'localhost',
      ...(process.env.REDIS_URL && { url: process.env.REDIS_URL })
    }
  };

  // Lead search queue
  leadSearchQueue = new Queue('lead search', redisConfig);
  
  // Lead enrichment queue
  enrichmentQueue = new Queue('lead enrichment', redisConfig);
  
  // Email verification queue
  verificationQueue = new Queue('email verification', redisConfig);
  
  // Outreach queue
  outreachQueue = new Queue('outreach', redisConfig);
  
  // Export queue
  exportQueue = new Queue('export', redisConfig);

  // Configure queue events
  setupQueueEvents();

  logger.info('Job queues initialized');
}

function setupQueueEvents() {
  const queues = {
    'lead-search': leadSearchQueue,
    'enrichment': enrichmentQueue,
    'verification': verificationQueue,
    'outreach': outreachQueue,
    'export': exportQueue
  };

  Object.entries(queues).forEach(([name, queue]) => {
    queue.on('completed', (job, result) => {
      logger.job(name, job.id, 'completed', { result });
    });

    queue.on('failed', (job, err) => {
      logger.job(name, job.id, 'failed', { error: err.message });
    });

    queue.on('stalled', (job) => {
      logger.job(name, job.id, 'stalled');
    });

    queue.on('progress', (job, progress) => {
      logger.job(name, job.id, 'progress', { progress });
    });
  });
}

// Add job helpers
async function addJob(queueName, data, options = {}) {
  const defaultOptions = {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 2000
    },
    removeOnComplete: 10,
    removeOnFail: 50
  };

  const mergedOptions = { ...defaultOptions, ...options };

  let queue;
  switch (queueName) {
    case 'lead-search':
      queue = leadSearchQueue;
      break;
    case 'enrichment':
      queue = enrichmentQueue;
      break;
    case 'verification':
      queue = verificationQueue;
      break;
    case 'outreach':
      queue = outreachQueue;
      break;
    case 'export':
      queue = exportQueue;
      break;
    default:
      throw new Error(`Unknown queue: ${queueName}`);
  }

  const job = await queue.add(data, mergedOptions);
  logger.job(queueName, job.id, 'added', { data });
  return job;
}

// Get job status
async function getJobStatus(queueName, jobId) {
  let queue;
  switch (queueName) {
    case 'lead-search':
      queue = leadSearchQueue;
      break;
    case 'enrichment':
      queue = enrichmentQueue;
      break;
    case 'verification':
      queue = verificationQueue;
      break;
    case 'outreach':
      queue = outreachQueue;
      break;
    case 'export':
      queue = exportQueue;
      break;
    default:
      throw new Error(`Unknown queue: ${queueName}`);
  }

  const job = await queue.getJob(jobId);
  if (!job) return null;

  return {
    id: job.id,
    data: job.data,
    progress: job.progress(),
    returnvalue: job.returnvalue,
    failedReason: job.failedReason,
    opts: job.opts,
    attemptsMade: job.attemptsMade,
    delay: job.delay,
    timestamp: job.timestamp,
    processedOn: job.processedOn,
    finishedOn: job.finishedOn
  };
}

// Queue statistics
async function getQueueStats(queueName) {
  let queue;
  switch (queueName) {
    case 'lead-search':
      queue = leadSearchQueue;
      break;
    case 'enrichment':
      queue = enrichmentQueue;
      break;
    case 'verification':
      queue = verificationQueue;
      break;
    case 'outreach':
      queue = outreachQueue;
      break;
    case 'export':
      queue = exportQueue;
      break;
    default:
      throw new Error(`Unknown queue: ${queueName}`);
  }

  const [waiting, active, completed, failed, delayed] = await Promise.all([
    queue.getWaiting(),
    queue.getActive(),
    queue.getCompleted(),
    queue.getFailed(),
    queue.getDelayed()
  ]);

  return {
    waiting: waiting.length,
    active: active.length,
    completed: completed.length,
    failed: failed.length,
    delayed: delayed.length
  };
}

// Clean old jobs
async function cleanQueue(queueName, maxAge = 24 * 60 * 60 * 1000) { // 24 hours
  let queue;
  switch (queueName) {
    case 'lead-search':
      queue = leadSearchQueue;
      break;
    case 'enrichment':
      queue = enrichmentQueue;
      break;
    case 'verification':
      queue = verificationQueue;
      break;
    case 'outreach':
      queue = outreachQueue;
      break;
    case 'export':
      queue = exportQueue;
      break;
    default:
      throw new Error(`Unknown queue: ${queueName}`);
  }

  await queue.clean(maxAge, 'completed');
  await queue.clean(maxAge, 'failed');
  logger.info(`Cleaned old jobs from ${queueName} queue`);
}

// Pause/Resume queues
async function pauseQueue(queueName) {
  let queue;
  switch (queueName) {
    case 'lead-search':
      queue = leadSearchQueue;
      break;
    case 'enrichment':
      queue = enrichmentQueue;
      break;
    case 'verification':
      queue = verificationQueue;
      break;
    case 'outreach':
      queue = outreachQueue;
      break;
    case 'export':
      queue = exportQueue;
      break;
    default:
      throw new Error(`Unknown queue: ${queueName}`);
  }

  await queue.pause();
  logger.info(`Paused ${queueName} queue`);
}

async function resumeQueue(queueName) {
  let queue;
  switch (queueName) {
    case 'lead-search':
      queue = leadSearchQueue;
      break;
    case 'enrichment':
      queue = enrichmentQueue;
      break;
    case 'verification':
      queue = verificationQueue;
      break;
    case 'outreach':
      queue = outreachQueue;
      break;
    case 'export':
      queue = exportQueue;
      break;
    default:
      throw new Error(`Unknown queue: ${queueName}`);
  }

  await queue.resume();
  logger.info(`Resumed ${queueName} queue`);
}

// Get all queues for monitoring
function getAllQueues() {
  return {
    'lead-search': leadSearchQueue,
    'enrichment': enrichmentQueue,
    'verification': verificationQueue,
    'outreach': outreachQueue,
    'export': exportQueue
  };
}

// Close all queues
async function closeQueues() {
  const queues = getAllQueues();
  
  await Promise.all(
    Object.values(queues).map(queue => queue.close())
  );
  
  logger.info('All job queues closed');
}

module.exports = {
  initializeQueues,
  addJob,
  getJobStatus,
  getQueueStats,
  cleanQueue,
  pauseQueue,
  resumeQueue,
  getAllQueues,
  closeQueues,
  
  // Direct queue access
  leadSearchQueue: () => leadSearchQueue,
  enrichmentQueue: () => enrichmentQueue,
  verificationQueue: () => verificationQueue,
  outreachQueue: () => outreachQueue,
  exportQueue: () => exportQueue
};
