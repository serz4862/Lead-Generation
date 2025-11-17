const express = require('express');
const { query } = require('../database/connection');
const { asyncHandler, NotFoundError, ValidationError } = require('../middleware/errorHandler');
const { body, validationResult, param, query: queryValidator } = require('express-validator');
const logger = require('../utils/logger');

const router = express.Router();

// Get leads with filtering, sorting, and pagination
router.get('/', [
  queryValidator('company').optional().trim(),
  queryValidator('industry').optional().trim(),
  queryValidator('location').optional().trim(),
  queryValidator('min_confidence').optional().isFloat({ min: 0, max: 1 }),
  queryValidator('tags').optional().isString(),
  queryValidator('created_after').optional().isISO8601(),
  queryValidator('page').optional().isInt({ min: 1 }),
  queryValidator('limit').optional().isInt({ min: 1, max: 100 }),
  queryValidator('sort').optional().isIn(['created_desc', 'created_asc', 'confidence_desc', 'confidence_asc', 'name_asc'])
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const {
    company,
    industry,
    location,
    min_confidence = 0.6,
    tags,
    created_after,
    page = 1,
    limit = 20,
    sort = 'created_desc'
  } = req.query;

  // Build WHERE conditions
  const conditions = ['user_id = $1'];
  const values = [req.user.id];
  let paramIndex = 2;

  if (company) {
    conditions.push(`company ILIKE $${paramIndex}`);
    values.push(`%${company}%`);
    paramIndex++;
  }

  if (industry) {
    conditions.push(`industry ILIKE $${paramIndex}`);
    values.push(`%${industry}%`);
    paramIndex++;
  }

  if (location) {
    conditions.push(`location ILIKE $${paramIndex}`);
    values.push(`%${location}%`);
    paramIndex++;
  }

  if (min_confidence) {
    conditions.push(`confidence_score >= $${paramIndex}`);
    values.push(parseFloat(min_confidence));
    paramIndex++;
  }

  if (tags) {
    const tagArray = tags.split(',').map(tag => tag.trim());
    conditions.push(`tags && $${paramIndex}`);
    values.push(tagArray);
    paramIndex++;
  }

  if (created_after) {
    conditions.push(`created_at >= $${paramIndex}`);
    values.push(created_after);
    paramIndex++;
  }

  // Build ORDER BY clause
  let orderBy;
  switch (sort) {
    case 'created_asc':
      orderBy = 'created_at ASC';
      break;
    case 'confidence_desc':
      orderBy = 'confidence_score DESC';
      break;
    case 'confidence_asc':
      orderBy = 'confidence_score ASC';
      break;
    case 'name_asc':
      orderBy = 'full_name ASC';
      break;
    default:
      orderBy = 'created_at DESC';
  }

  // Calculate offset
  const offset = (parseInt(page) - 1) * parseInt(limit);

  // Get total count
  const countQuery = `
    SELECT COUNT(*) as total
    FROM leads
    WHERE ${conditions.join(' AND ')}
  `;
  
  const countResult = await query(countQuery, values);
  const total = parseInt(countResult.rows[0].total);

  // Get leads
  const leadsQuery = `
    SELECT l.*, c.logo_url as company_logo
    FROM leads l
    LEFT JOIN companies c ON l.company_domain = c.domain
    WHERE ${conditions.join(' AND ')}
    ORDER BY ${orderBy}
    LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
  `;

  values.push(parseInt(limit), offset);
  const leadsResult = await query(leadsQuery, values);

  // Calculate pagination info
  const pages = Math.ceil(total / parseInt(limit));
  const hasNext = parseInt(page) < pages;
  const hasPrev = parseInt(page) > 1;

  logger.api(req, res, Date.now() - req.startTime);

  res.json({
    leads: leadsResult.rows,
    pagination: {
      page: parseInt(page),
      limit: parseInt(limit),
      total,
      pages,
      has_next: hasNext,
      has_prev: hasPrev
    }
  });
}));

// Get single lead by ID
router.get('/:leadId', [
  param('leadId').notEmpty().trim()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { leadId } = req.params;

  const result = await query(`
    SELECT l.*, c.logo_url as company_logo, c.description as company_description,
           c.linkedin_url as company_linkedin, c.technologies as company_technologies
    FROM leads l
    LEFT JOIN companies c ON l.company_domain = c.domain
    WHERE l.id = $1 AND l.user_id = $2
  `, [leadId, req.user.id]);

  if (result.rows.length === 0) {
    throw new NotFoundError(`Lead with ID '${leadId}' not found`);
  }

  // Get recent actions for this lead
  const actionsResult = await query(`
    SELECT action_type, channel, status, scheduled_at, sent_at, delivery_status, created_at
    FROM lead_actions
    WHERE lead_id = $1 AND user_id = $2
    ORDER BY created_at DESC
    LIMIT 10
  `, [leadId, req.user.id]);

  const lead = result.rows[0];
  lead.recent_actions = actionsResult.rows;

  logger.api(req, res, Date.now() - req.startTime);

  res.json(lead);
}));

// Update lead
router.put('/:leadId', [
  param('leadId').notEmpty().trim(),
  body('first_name').optional().trim().isLength({ max: 100 }),
  body('last_name').optional().trim().isLength({ max: 100 }),
  body('title').optional().trim().isLength({ max: 200 }),
  body('email').optional().isEmail(),
  body('phone').optional().trim().isLength({ max: 50 }),
  body('location').optional().trim().isLength({ max: 255 }),
  body('tags').optional().isArray(),
  body('notes').optional().trim(),
  body('contact_status').optional().isIn(['new', 'contacted', 'replied', 'interested', 'qualified', 'unqualified', 'do_not_contact'])
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { leadId } = req.params;

  // Check if lead exists and belongs to user
  const existingLead = await query(
    'SELECT id FROM leads WHERE id = $1 AND user_id = $2',
    [leadId, req.user.id]
  );

  if (existingLead.rows.length === 0) {
    throw new NotFoundError(`Lead with ID '${leadId}' not found`);
  }

  const updates = {};
  const values = [leadId, req.user.id];
  const setParts = [];
  let paramIndex = 3;

  // Build dynamic update query
  const updateableFields = [
    'first_name', 'last_name', 'title', 'email', 'phone', 
    'location', 'tags', 'notes', 'contact_status'
  ];

  updateableFields.forEach(field => {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
      setParts.push(`${field} = $${paramIndex}`);
      values.push(req.body[field]);
      paramIndex++;
    }
  });

  if (setParts.length === 0) {
    return res.status(400).json({
      error: 'no_updates',
      message: 'No valid fields to update'
    });
  }

  // Update full_name if first or last name changed
  if (req.body.first_name !== undefined || req.body.last_name !== undefined) {
    const first = req.body.first_name ?? '';
    const last = req.body.last_name ?? '';
    setParts.push(`full_name = $${paramIndex}`);
    values.push(`${first} ${last}`.trim());
    paramIndex++;
  }

  setParts.push('updated_at = NOW()');

  const updateQuery = `
    UPDATE leads
    SET ${setParts.join(', ')}
    WHERE id = $1 AND user_id = $2
    RETURNING *
  `;

  const result = await query(updateQuery, values);
  const lead = result.rows[0];

  // Log audit trail
  await query(`
    INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
    VALUES ($1, 'lead', $2, 'update', $3, $4)
  `, [req.user.id, leadId, JSON.stringify(updates), req.ip]);

  logger.business('Lead updated', { 
    userId: req.user.id, 
    leadId, 
    updates: Object.keys(updates)
  });

  res.json({
    message: 'Lead updated successfully',
    lead
  });
}));

// Delete lead (GDPR compliance)
router.delete('/:leadId', [
  param('leadId').notEmpty().trim()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { leadId } = req.params;

  // Check if lead exists and belongs to user
  const existingLead = await query(
    'SELECT id, full_name FROM leads WHERE id = $1 AND user_id = $2',
    [leadId, req.user.id]
  );

  if (existingLead.rows.length === 0) {
    throw new NotFoundError(`Lead with ID '${leadId}' not found`);
  }

  const lead = existingLead.rows[0];

  // Delete lead and related data (CASCADE will handle lead_actions)
  await query('DELETE FROM leads WHERE id = $1 AND user_id = $2', [leadId, req.user.id]);

  // Log audit trail
  await query(`
    INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
    VALUES ($1, 'lead', $2, 'delete', $3, $4)
  `, [req.user.id, leadId, JSON.stringify({ full_name: lead.full_name }), req.ip]);

  logger.business('Lead deleted', { 
    userId: req.user.id, 
    leadId,
    leadName: lead.full_name
  });

  res.status(204).send();
}));

// Bulk update leads
router.patch('/bulk', [
  body('lead_ids').isArray({ min: 1, max: 100 }),
  body('updates').isObject(),
  body('updates.contact_status').optional().isIn(['new', 'contacted', 'replied', 'interested', 'qualified', 'unqualified', 'do_not_contact']),
  body('updates.tags').optional().isArray()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { lead_ids, updates } = req.body;

  // Validate that user owns all leads
  const ownedLeads = await query(`
    SELECT id FROM leads 
    WHERE id = ANY($1) AND user_id = $2
  `, [lead_ids, req.user.id]);

  if (ownedLeads.rows.length !== lead_ids.length) {
    return res.status(403).json({
      error: 'forbidden',
      message: 'Some leads do not belong to the current user'
    });
  }

  const setParts = [];
  const values = [lead_ids, req.user.id];
  let paramIndex = 3;

  if (updates.contact_status) {
    setParts.push(`contact_status = $${paramIndex}`);
    values.push(updates.contact_status);
    paramIndex++;
  }

  if (updates.tags) {
    setParts.push(`tags = $${paramIndex}`);
    values.push(updates.tags);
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
    UPDATE leads
    SET ${setParts.join(', ')}
    WHERE id = ANY($1) AND user_id = $2
    RETURNING id, full_name, contact_status, tags
  `;

  const result = await query(updateQuery, values);

  // Log audit trail
  await query(`
    INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
    VALUES ($1, 'lead', $2, 'bulk_update', $3, $4)
  `, [req.user.id, 'bulk', JSON.stringify({ lead_ids, updates }), req.ip]);

  logger.business('Bulk lead update', { 
    userId: req.user.id, 
    leadCount: result.rows.length,
    updates
  });

  res.json({
    message: `Successfully updated ${result.rows.length} leads`,
    updated_leads: result.rows
  });
}));

// Search leads with text search
router.get('/search/:searchTerm', [
  param('searchTerm').notEmpty().trim().isLength({ min: 2 }),
  queryValidator('limit').optional().isInt({ min: 1, max: 50 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { searchTerm } = req.params;
  const { limit = 20 } = req.query;

  // Use PostgreSQL full-text search with trigram similarity
  const result = await query(`
    SELECT *, 
           similarity(full_name || ' ' || company, $2) as similarity_score
    FROM leads
    WHERE user_id = $1 
    AND (
      full_name ILIKE $3 OR 
      company ILIKE $3 OR 
      email ILIKE $3 OR
      title ILIKE $3 OR
      similarity(full_name || ' ' || company, $2) > 0.2
    )
    ORDER BY similarity_score DESC, confidence_score DESC
    LIMIT $4
  `, [req.user.id, searchTerm, `%${searchTerm}%`, parseInt(limit)]);

  logger.api(req, res, Date.now() - req.startTime);

  res.json({
    search_term: searchTerm,
    results: result.rows,
    count: result.rows.length
  });
}));

module.exports = router;
