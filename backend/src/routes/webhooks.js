const express = require('express');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const { query } = require('../database/connection');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { body, validationResult, param } = require('express-validator');
const logger = require('../utils/logger');

const router = express.Router();

// Register a new webhook
router.post('/register', [
  body('url').isURL(),
  body('events').isArray({ min: 1 }),
  body('events.*').isIn(['lead.created', 'lead.enriched', 'lead.verified', 'lead.failed', 'export.completed', 'action.completed']),
  body('secret').optional().isLength({ min: 8 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { url, events, active = true } = req.body;
  let { secret } = req.body;

  // Generate secret if not provided
  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex');
  }

  const webhookId = uuidv4();

  // Save webhook
  const result = await query(`
    INSERT INTO webhooks (id, user_id, url, events, secret, active)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING *
  `, [webhookId, req.user.id, url, events, secret, active]);

  const webhook = result.rows[0];

  logger.business('Webhook registered', {
    userId: req.user.id,
    webhookId,
    url,
    events
  });

  res.status(201).json({
    webhook_id: webhookId,
    url,
    events,
    secret,
    active,
    created_at: webhook.created_at
  });
}));

// List user's webhooks
router.get('/', asyncHandler(async (req, res) => {
  const result = await query(`
    SELECT id, url, events, active, created_at, last_triggered_at
    FROM webhooks
    WHERE user_id = $1
    ORDER BY created_at DESC
  `, [req.user.id]);

  res.json({
    webhooks: result.rows
  });
}));

// Get webhook details
router.get('/:webhookId', [
  param('webhookId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { webhookId } = req.params;

  const result = await query(`
    SELECT id, url, events, active, created_at, last_triggered_at
    FROM webhooks
    WHERE id = $1 AND user_id = $2
  `, [webhookId, req.user.id]);

  if (result.rows.length === 0) {
    throw new NotFoundError(`Webhook with ID '${webhookId}' not found`);
  }

  res.json(result.rows[0]);
}));

// Update webhook
router.put('/:webhookId', [
  param('webhookId').isUUID(),
  body('url').optional().isURL(),
  body('events').optional().isArray({ min: 1 }),
  body('active').optional().isBoolean()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { webhookId } = req.params;
  const { url, events, active } = req.body;

  // Check if webhook exists
  const existingWebhook = await query(
    'SELECT id FROM webhooks WHERE id = $1 AND user_id = $2',
    [webhookId, req.user.id]
  );

  if (existingWebhook.rows.length === 0) {
    throw new NotFoundError(`Webhook with ID '${webhookId}' not found`);
  }

  const updates = {};
  const setParts = [];
  const values = [webhookId, req.user.id];
  let paramIndex = 3;

  if (url !== undefined) {
    updates.url = url;
    setParts.push(`url = $${paramIndex}`);
    values.push(url);
    paramIndex++;
  }

  if (events !== undefined) {
    updates.events = events;
    setParts.push(`events = $${paramIndex}`);
    values.push(events);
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

  const updateQuery = `
    UPDATE webhooks
    SET ${setParts.join(', ')}
    WHERE id = $1 AND user_id = $2
    RETURNING id, url, events, active, created_at
  `;

  const result = await query(updateQuery, values);

  logger.business('Webhook updated', {
    userId: req.user.id,
    webhookId,
    updates
  });

  res.json(result.rows[0]);
}));

// Delete webhook
router.delete('/:webhookId', [
  param('webhookId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { webhookId } = req.params;

  const result = await query(
    'DELETE FROM webhooks WHERE id = $1 AND user_id = $2 RETURNING id',
    [webhookId, req.user.id]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError(`Webhook with ID '${webhookId}' not found`);
  }

  logger.business('Webhook deleted', {
    userId: req.user.id,
    webhookId
  });

  res.status(204).send();
}));

// Get webhook delivery logs
router.get('/:webhookId/deliveries', [
  param('webhookId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { webhookId } = req.params;
  const { page = 1, limit = 20 } = req.query;

  // Verify webhook belongs to user
  const webhookResult = await query(
    'SELECT id FROM webhooks WHERE id = $1 AND user_id = $2',
    [webhookId, req.user.id]
  );

  if (webhookResult.rows.length === 0) {
    throw new NotFoundError(`Webhook with ID '${webhookId}' not found`);
  }

  const offset = (parseInt(page) - 1) * parseInt(limit);

  const deliveriesResult = await query(`
    SELECT id, event_type, response_status, delivered_at, attempts, created_at
    FROM webhook_deliveries
    WHERE webhook_id = $1
    ORDER BY created_at DESC
    LIMIT $2 OFFSET $3
  `, [webhookId, parseInt(limit), offset]);

  const countResult = await query(
    'SELECT COUNT(*) as total FROM webhook_deliveries WHERE webhook_id = $1',
    [webhookId]
  );

  const total = parseInt(countResult.rows[0].total);
  const pages = Math.ceil(total / parseInt(limit));

  res.json({
    deliveries: deliveriesResult.rows,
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

module.exports = router;
