const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../database/connection');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { body, validationResult, param } = require('express-validator');
const { requireQuota, incrementUsage } = require('../middleware/auth');
const logger = require('../utils/logger');
const { addJob } = require('../queue/jobs');

const router = express.Router();

// Start a new lead search job
router.post('/', [
  requireQuota('leads'),
  body('target_verticals').isArray({ min: 1 }),
  body('geographical_filters').optional().isArray(),
  body('lead_persona').isObject(),
  body('lead_persona.titles').optional().isArray(),
  body('lead_persona.seniority_levels').optional().isArray(),
  body('lead_persona.departments').optional().isArray(),
  body('company_filters').optional().isObject(),
  body('sources').optional().isArray(),
  body('max_results').optional().isInt({ min: 1, max: 10000 }),
  body('enrichment_level').optional().isIn(['basic', 'full']),
  body('confidence_threshold').optional().isFloat({ min: 0, max: 1 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const {
    target_verticals,
    geographical_filters = [],
    lead_persona,
    company_filters = {},
    sources = ['google_search', 'clearbit'],
    max_results = 100,
    enrichment_level = 'basic',
    confidence_threshold = 0.6
  } = req.body;

  // Validate persona requirements
  if (!lead_persona.titles && !lead_persona.departments && !lead_persona.keywords) {
    throw new ValidationError('Lead persona must include at least titles, departments, or keywords');
  }

  // Create search job
  const jobId = uuidv4();
  const searchCriteria = {
    target_verticals,
    geographical_filters,
    lead_persona,
    company_filters,
    sources,
    max_results,
    enrichment_level,
    confidence_threshold
  };

  // Estimate completion time based on complexity
  const complexity = calculateSearchComplexity(searchCriteria);
  const estimatedMinutes = Math.ceil(complexity * max_results / 100);
  const estimatedCompletionTime = new Date(Date.now() + estimatedMinutes * 60000);

  // Calculate cost estimate
  const costEstimate = calculateCostEstimate(searchCriteria, max_results);

  // Create job in database
  const result = await query(`
    INSERT INTO search_jobs (id, user_id, search_criteria, estimated_completion_time)
    VALUES ($1, $2, $3, $4)
    RETURNING *
  `, [jobId, req.user.id, JSON.stringify(searchCriteria), estimatedCompletionTime]);

  const job = result.rows[0];

  // Add to job queue
  await addJob('lead-search', {
    jobId,
    userId: req.user.id,
    searchCriteria
  }, {
    delay: 0,
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 2000
    }
  });

  logger.business('Lead search job created', {
    userId: req.user.id,
    jobId,
    criteria: searchCriteria,
    maxResults: max_results
  });

  res.status(202).json({
    job_id: jobId,
    status: job.status,
    estimated_results: Math.min(max_results, 500), // Conservative estimate
    estimated_completion_time: estimatedCompletionTime.toISOString(),
    cost_estimate: costEstimate
  });
}));

// Get search job status and results
router.get('/:jobId', [
  param('jobId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { jobId } = req.params;

  // Get job details
  const jobResult = await query(`
    SELECT * FROM search_jobs 
    WHERE id = $1 AND user_id = $2
  `, [jobId, req.user.id]);

  if (jobResult.rows.length === 0) {
    throw new NotFoundError(`Search job with ID '${jobId}' not found`);
  }

  const job = jobResult.rows[0];

  // Get sample leads (up to 3)
  const sampleLeads = await query(`
    SELECT * FROM leads 
    WHERE search_job_id = $1 AND user_id = $2
    ORDER BY confidence_score DESC
    LIMIT 3
  `, [jobId, req.user.id]);

  // Parse errors JSON safely
  let errors_array = [];
  try {
    errors_array = job.errors ? JSON.parse(job.errors) : [];
  } catch (e) {
    logger.error('Failed to parse job errors:', e);
  }

  const response = {
    job_id: jobId,
    status: job.status,
    progress: parseFloat(job.progress),
    results_count: job.results_count,
    enriched_count: job.enriched_count,
    verified_count: job.verified_count,
    skipped_count: job.skipped_count,
    error_count: job.error_count,
    errors: errors_array,
    sample_leads: sampleLeads.rows,
    estimated_completion_time: job.estimated_completion_time,
    started_at: job.started_at,
    completed_at: job.completed_at
  };

  logger.api(req, res, Date.now() - req.startTime);
  res.json(response);
}));

// Cancel a search job
router.delete('/:jobId', [
  param('jobId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { jobId } = req.params;

  // Check if job exists and belongs to user
  const jobResult = await query(`
    SELECT status FROM search_jobs 
    WHERE id = $1 AND user_id = $2
  `, [jobId, req.user.id]);

  if (jobResult.rows.length === 0) {
    throw new NotFoundError(`Search job with ID '${jobId}' not found`);
  }

  const job = jobResult.rows[0];

  if (job.status === 'completed' || job.status === 'failed') {
    return res.status(400).json({
      error: 'job_not_cancellable',
      message: 'Cannot cancel a job that is already completed or failed'
    });
  }

  // Update job status
  await query(`
    UPDATE search_jobs 
    SET status = 'cancelled', completed_at = NOW()
    WHERE id = $1 AND user_id = $2
  `, [jobId, req.user.id]);

  // TODO: Cancel the actual job in the queue
  // This would require implementing job cancellation in the queue system

  logger.business('Search job cancelled', {
    userId: req.user.id,
    jobId
  });

  res.status(204).send();
}));

// Get all search jobs for user
router.get('/', asyncHandler(async (req, res) => {
  const { page = 1, limit = 20, status } = req.query;

  const conditions = ['user_id = $1'];
  const values = [req.user.id];
  let paramIndex = 2;

  if (status) {
    conditions.push(`status = $${paramIndex}`);
    values.push(status);
    paramIndex++;
  }

  const offset = (parseInt(page) - 1) * parseInt(limit);

  // Get total count
  const countResult = await query(`
    SELECT COUNT(*) as total FROM search_jobs
    WHERE ${conditions.join(' AND ')}
  `, values.slice(0, paramIndex - 1));

  const total = parseInt(countResult.rows[0].total);

  // Get jobs
  const jobsResult = await query(`
    SELECT id, status, progress, results_count, enriched_count, 
           verified_count, error_count, created_at, started_at, 
           completed_at, estimated_completion_time
    FROM search_jobs
    WHERE ${conditions.join(' AND ')}
    ORDER BY created_at DESC
    LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
  `, [...values.slice(0, paramIndex - 1), parseInt(limit), offset]);

  const pages = Math.ceil(total / parseInt(limit));

  res.json({
    jobs: jobsResult.rows,
    pagination: {
      page: parseInt(page),
      limit: parseInt(limit),
      total,
      pages,
      has_next: parseInt(page) < pages,
      has_prev: parseInt(page) > 1
    }
  });
}));

// Helper functions
function calculateSearchComplexity(criteria) {
  let complexity = 1;
  
  // More verticals = higher complexity
  complexity += criteria.target_verticals.length * 0.2;
  
  // Geographic filters add complexity
  complexity += criteria.geographical_filters.length * 0.1;
  
  // Multiple sources increase complexity
  complexity += criteria.sources.length * 0.3;
  
  // Full enrichment is more complex
  if (criteria.enrichment_level === 'full') {
    complexity += 0.5;
  }
  
  // Company filters add complexity
  const companyFilterCount = Object.keys(criteria.company_filters).length;
  complexity += companyFilterCount * 0.1;
  
  return Math.max(complexity, 0.5); // Minimum complexity
}

function calculateCostEstimate(criteria, maxResults) {
  const baseLeadCost = 0.1; // $0.10 per lead
  const enrichmentCost = criteria.enrichment_level === 'full' ? 0.05 : 0.02;
  const verificationCost = 0.02;
  
  const estimatedLeads = Math.min(maxResults, 500);
  const totalCost = estimatedLeads * (baseLeadCost + enrichmentCost + verificationCost);
  
  return {
    credits: Math.ceil(totalCost * 10), // Convert to credits (1 credit = $0.01)
    currency: 'USD',
    amount: parseFloat(totalCost.toFixed(2))
  };
}

module.exports = router;
