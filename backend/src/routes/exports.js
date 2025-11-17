const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../database/connection');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { body, validationResult, param } = require('express-validator');
const { addJob } = require('../queue/jobs');
const logger = require('../utils/logger');

const router = express.Router();

// Request CSV export of leads
router.post('/export', [
  body('filters').optional().isObject(),
  body('format').optional().isIn(['csv', 'xlsx', 'json']),
  body('fields').optional().isArray(),
  body('filename').optional().trim().isLength({ max: 255 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const {
    filters = {},
    format = 'csv',
    fields,
    filename
  } = req.body;

  const exportId = uuidv4();

  // Estimate record count based on filters
  let recordCountQuery = 'SELECT COUNT(*) as count FROM leads WHERE user_id = $1';
  const queryParams = [req.user.id];
  let paramIndex = 2;

  // Apply filters to count query
  const conditions = [];

  if (filters.company) {
    conditions.push(`company ILIKE $${paramIndex}`);
    queryParams.push(`%${filters.company}%`);
    paramIndex++;
  }

  if (filters.industry) {
    conditions.push(`industry ILIKE $${paramIndex}`);
    queryParams.push(`%${filters.industry}%`);
    paramIndex++;
  }

  if (filters.min_confidence) {
    conditions.push(`confidence_score >= $${paramIndex}`);
    queryParams.push(parseFloat(filters.min_confidence));
    paramIndex++;
  }

  if (filters.created_after) {
    conditions.push(`created_at >= $${paramIndex}`);
    queryParams.push(filters.created_after);
    paramIndex++;
  }

  if (conditions.length > 0) {
    recordCountQuery += ' AND ' + conditions.join(' AND ');
  }

  const countResult = await query(recordCountQuery, queryParams);
  const recordCount = parseInt(countResult.rows[0].count);

  if (recordCount === 0) {
    return res.status(400).json({
      error: 'no_data',
      message: 'No leads found matching the specified filters'
    });
  }

  // Create export record
  const exportResult = await query(`
    INSERT INTO exports (id, user_id, format, filters, record_count, filename)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING *
  `, [
    exportId,
    req.user.id,
    format,
    JSON.stringify(filters),
    recordCount,
    filename || `leads_export_${new Date().toISOString().split('T')[0]}.${format}`
  ]);

  const exportRecord = exportResult.rows[0];

  // Queue export job
  await addJob('export', {
    exportId,
    userId: req.user.id,
    filters,
    format,
    fields,
    filename: exportRecord.filename
  });

  logger.business('Export requested', {
    userId: req.user.id,
    exportId,
    format,
    recordCount
  });

  res.status(202).json({
    export_id: exportId,
    status: 'queued',
    estimated_completion_time: new Date(Date.now() + Math.ceil(recordCount / 1000) * 60000).toISOString(),
    record_count: recordCount
  });
}));

// Get export status
router.get('/export/:exportId', [
  param('exportId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { exportId } = req.params;

  const result = await query(`
    SELECT * FROM exports
    WHERE id = $1 AND user_id = $2
  `, [exportId, req.user.id]);

  if (result.rows.length === 0) {
    throw new NotFoundError(`Export with ID '${exportId}' not found`);
  }

  const exportRecord = result.rows[0];

  res.json({
    export_id: exportRecord.id,
    status: exportRecord.status,
    format: exportRecord.format,
    record_count: exportRecord.record_count,
    filename: exportRecord.filename,
    file_url: exportRecord.file_url,
    created_at: exportRecord.created_at,
    completed_at: exportRecord.completed_at,
    expires_at: exportRecord.expires_at
  });
}));

// List user's exports
router.get('/exports', asyncHandler(async (req, res) => {
  const { page = 1, limit = 20 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);

  const exportsResult = await query(`
    SELECT id, status, format, record_count, filename, created_at, completed_at, expires_at
    FROM exports
    WHERE user_id = $1
    ORDER BY created_at DESC
    LIMIT $2 OFFSET $3
  `, [req.user.id, parseInt(limit), offset]);

  const countResult = await query(
    'SELECT COUNT(*) as total FROM exports WHERE user_id = $1',
    [req.user.id]
  );

  const total = parseInt(countResult.rows[0].total);
  const pages = Math.ceil(total / parseInt(limit));

  res.json({
    exports: exportsResult.rows,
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

// Delete export
router.delete('/export/:exportId', [
  param('exportId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { exportId } = req.params;

  const result = await query(
    'DELETE FROM exports WHERE id = $1 AND user_id = $2 RETURNING id, filename',
    [exportId, req.user.id]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError(`Export with ID '${exportId}' not found`);
  }

  // TODO: Delete actual file from S3
  const deletedExport = result.rows[0];

  logger.business('Export deleted', {
    userId: req.user.id,
    exportId,
    filename: deletedExport.filename
  });

  res.status(204).send();
}));

module.exports = router;
