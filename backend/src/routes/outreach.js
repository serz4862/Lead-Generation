const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../database/connection');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { body, validationResult, param } = require('express-validator');
const logger = require('../utils/logger');

const router = express.Router();

// Get available outreach sequences
router.get('/sequences', asyncHandler(async (req, res) => {
  const result = await query(`
    SELECT id, name, description, vertical, active, steps, created_at
    FROM outreach_sequences
    WHERE user_id = $1 OR user_id IS NULL
    ORDER BY user_id NULLS LAST, created_at DESC
  `, [req.user.id]);

  const sequences = result.rows.map(seq => ({
    sequence_id: seq.id,
    name: seq.name,
    description: seq.description,
    vertical: seq.vertical,
    active: seq.active,
    steps: seq.steps,
    created_at: seq.created_at,
    is_template: seq.user_id === null
  }));

  res.json({ sequences });
}));

// Get specific sequence
router.get('/sequences/:sequenceId', [
  param('sequenceId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { sequenceId } = req.params;

  const result = await query(`
    SELECT * FROM outreach_sequences
    WHERE id = $1 AND (user_id = $2 OR user_id IS NULL)
  `, [sequenceId, req.user.id]);

  if (result.rows.length === 0) {
    throw new NotFoundError(`Sequence with ID '${sequenceId}' not found`);
  }

  const sequence = result.rows[0];

  res.json({
    sequence_id: sequence.id,
    name: sequence.name,
    description: sequence.description,
    vertical: sequence.vertical,
    active: sequence.active,
    steps: sequence.steps,
    created_at: sequence.created_at,
    updated_at: sequence.updated_at,
    is_template: sequence.user_id === null
  });
}));

// Create new sequence
router.post('/sequences', [
  body('name').trim().isLength({ min: 1, max: 255 }),
  body('description').optional().trim(),
  body('vertical').optional().trim(),
  body('steps').isArray({ min: 1, max: 10 }),
  body('steps.*.step_number').isInt({ min: 1 }),
  body('steps.*.delay_hours').isInt({ min: 0 }),
  body('steps.*.channel').isIn(['email', 'linkedin', 'sms', 'whatsapp']),
  body('steps.*.template').isObject()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { name, description, vertical, steps } = req.body;

  // Validate step numbers are sequential
  const stepNumbers = steps.map(step => step.step_number).sort((a, b) => a - b);
  for (let i = 0; i < stepNumbers.length; i++) {
    if (stepNumbers[i] !== i + 1) {
      throw new ValidationError('Step numbers must be sequential starting from 1');
    }
  }

  const sequenceId = uuidv4();

  const result = await query(`
    INSERT INTO outreach_sequences (id, user_id, name, description, vertical, steps)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING *
  `, [sequenceId, req.user.id, name, description, vertical, JSON.stringify(steps)]);

  const sequence = result.rows[0];

  logger.business('Outreach sequence created', {
    userId: req.user.id,
    sequenceId,
    name,
    stepCount: steps.length
  });

  res.status(201).json({
    sequence_id: sequence.id,
    name: sequence.name,
    description: sequence.description,
    vertical: sequence.vertical,
    active: sequence.active,
    steps: sequence.steps,
    created_at: sequence.created_at
  });
}));

// Update sequence
router.put('/sequences/:sequenceId', [
  param('sequenceId').isUUID(),
  body('name').optional().trim().isLength({ min: 1, max: 255 }),
  body('description').optional().trim(),
  body('vertical').optional().trim(),
  body('steps').optional().isArray({ min: 1, max: 10 }),
  body('active').optional().isBoolean()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { sequenceId } = req.params;
  const { name, description, vertical, steps, active } = req.body;

  // Check if sequence exists and belongs to user
  const existingSequence = await query(
    'SELECT id FROM outreach_sequences WHERE id = $1 AND user_id = $2',
    [sequenceId, req.user.id]
  );

  if (existingSequence.rows.length === 0) {
    throw new NotFoundError(`Sequence with ID '${sequenceId}' not found`);
  }

  const updates = {};
  const setParts = [];
  const values = [sequenceId, req.user.id];
  let paramIndex = 3;

  if (name !== undefined) {
    updates.name = name;
    setParts.push(`name = $${paramIndex}`);
    values.push(name);
    paramIndex++;
  }

  if (description !== undefined) {
    updates.description = description;
    setParts.push(`description = $${paramIndex}`);
    values.push(description);
    paramIndex++;
  }

  if (vertical !== undefined) {
    updates.vertical = vertical;
    setParts.push(`vertical = $${paramIndex}`);
    values.push(vertical);
    paramIndex++;
  }

  if (steps !== undefined) {
    updates.steps = steps;
    setParts.push(`steps = $${paramIndex}`);
    values.push(JSON.stringify(steps));
    paramIndex++;
  }

  if (active !== undefined) {
    updates.active = active;
    setParts.push(`active = $${paramIndex}`);
    values.push(active);
    paramIndex++;
  }

  if (setParts.length === 0) {
    return res.status(400).json({
      error: 'no_updates',
      message: 'No valid fields to update'
    });
  }

  setParts.push('updated_at = NOW()');

  const updateQuery = `
    UPDATE outreach_sequences
    SET ${setParts.join(', ')}
    WHERE id = $1 AND user_id = $2
    RETURNING *
  `;

  const result = await query(updateQuery, values);
  const sequence = result.rows[0];

  logger.business('Outreach sequence updated', {
    userId: req.user.id,
    sequenceId,
    updates: Object.keys(updates)
  });

  res.json({
    sequence_id: sequence.id,
    name: sequence.name,
    description: sequence.description,
    vertical: sequence.vertical,
    active: sequence.active,
    steps: sequence.steps,
    updated_at: sequence.updated_at
  });
}));

// Delete sequence
router.delete('/sequences/:sequenceId', [
  param('sequenceId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { sequenceId } = req.params;

  const result = await query(
    'DELETE FROM outreach_sequences WHERE id = $1 AND user_id = $2 RETURNING name',
    [sequenceId, req.user.id]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError(`Sequence with ID '${sequenceId}' not found`);
  }

  const sequenceName = result.rows[0].name;

  logger.business('Outreach sequence deleted', {
    userId: req.user.id,
    sequenceId,
    sequenceName
  });

  res.status(204).send();
}));

// Get sequence analytics
router.get('/sequences/:sequenceId/analytics', [
  param('sequenceId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { sequenceId } = req.params;

  // Verify sequence belongs to user
  const sequenceResult = await query(
    'SELECT name FROM outreach_sequences WHERE id = $1 AND user_id = $2',
    [sequenceId, req.user.id]
  );

  if (sequenceResult.rows.length === 0) {
    throw new NotFoundError(`Sequence with ID '${sequenceId}' not found`);
  }

  // Get analytics data
  const analyticsResult = await query(`
    SELECT 
      COUNT(*) as total_leads,
      COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed,
      COUNT(CASE WHEN status = 'failed' THEN 1 END) as failed,
      COUNT(CASE WHEN delivery_status = 'delivered' THEN 1 END) as delivered,
      COUNT(CASE WHEN opened_at IS NOT NULL THEN 1 END) as opened,
      COUNT(CASE WHEN clicked_at IS NOT NULL THEN 1 END) as clicked,
      COUNT(CASE WHEN replied_at IS NOT NULL THEN 1 END) as replied
    FROM lead_actions
    WHERE sequence_id = $1 AND user_id = $2
  `, [sequenceId, req.user.id]);

  const analytics = analyticsResult.rows[0];

  // Calculate rates
  const totalDelivered = parseInt(analytics.delivered) || 1;
  
  res.json({
    sequence_id: sequenceId,
    sequence_name: sequenceResult.rows[0].name,
    total_leads: parseInt(analytics.total_leads),
    performance: {
      completed: parseInt(analytics.completed),
      failed: parseInt(analytics.failed),
      delivered: parseInt(analytics.delivered),
      opened: parseInt(analytics.opened),
      clicked: parseInt(analytics.clicked),
      replied: parseInt(analytics.replied)
    },
    rates: {
      delivery_rate: (parseInt(analytics.delivered) / Math.max(1, parseInt(analytics.total_leads))) * 100,
      open_rate: (parseInt(analytics.opened) / totalDelivered) * 100,
      click_rate: (parseInt(analytics.clicked) / totalDelivered) * 100,
      reply_rate: (parseInt(analytics.replied) / totalDelivered) * 100
    }
  });
}));

module.exports = router;
