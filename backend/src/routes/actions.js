const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../database/connection');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { body, validationResult } = require('express-validator');
const { requireQuota, incrementUsage } = require('../middleware/auth');
const { addJob } = require('../queue/jobs');
const logger = require('../utils/logger');

const router = express.Router({ mergeParams: true });

// Execute action on a lead
router.post('/', [
  body('action').isIn(['send-email', 'add-to-sequence', 'book-meeting', 'add-note', 'mark-contacted', 'mark-do-not-contact']),
  body('parameters').optional().isObject()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { leadId } = req.params;
  const { action, parameters = {} } = req.body;

  // Verify lead exists and belongs to user
  const leadResult = await query(
    'SELECT * FROM leads WHERE id = $1 AND user_id = $2',
    [leadId, req.user.id]
  );

  if (leadResult.rows.length === 0) {
    throw new NotFoundError(`Lead with ID '${leadId}' not found`);
  }

  const lead = leadResult.rows[0];

  // Check if lead is marked as do not contact
  if (lead.contact_status === 'do_not_contact' && action !== 'mark-contacted') {
    return res.status(400).json({
      error: 'lead_do_not_contact',
      message: 'Cannot perform actions on leads marked as do not contact'
    });
  }

  const actionId = uuidv4();
  let scheduledAt = parameters.send_at ? new Date(parameters.send_at) : new Date();

  // Validate action-specific parameters
  await validateActionParameters(action, parameters, req.user);

  // Create action record
  const actionData = {
    id: actionId,
    lead_id: leadId,
    user_id: req.user.id,
    action_type: action,
    status: 'queued',
    scheduled_at: scheduledAt
  };

  // Handle different action types
  switch (action) {
    case 'send-email':
      await handleSendEmailAction(actionData, parameters, lead);
      break;
    
    case 'add-to-sequence':
      await handleAddToSequenceAction(actionData, parameters, lead);
      break;
    
    case 'book-meeting':
      await handleBookMeetingAction(actionData, parameters, lead);
      break;
    
    case 'add-note':
      await handleAddNoteAction(actionData, parameters, lead, req.user.id);
      break;
    
    case 'mark-contacted':
    case 'mark-do-not-contact':
      await handleMarkContactAction(actionData, action, lead, req.user.id);
      break;
  }

  logger.business('Lead action created', {
    userId: req.user.id,
    leadId,
    actionId,
    actionType: action
  });

  res.status(202).json({
    action_id: actionId,
    status: 'queued',
    scheduled_at: scheduledAt.toISOString(),
    message: `${action} action queued successfully`
  });
}));

// Get actions for a lead
router.get('/', asyncHandler(async (req, res) => {
  const { leadId } = req.params;
  const { page = 1, limit = 20 } = req.query;

  // Verify lead exists and belongs to user
  const leadResult = await query(
    'SELECT id FROM leads WHERE id = $1 AND user_id = $2',
    [leadId, req.user.id]
  );

  if (leadResult.rows.length === 0) {
    throw new NotFoundError(`Lead with ID '${leadId}' not found`);
  }

  const offset = (parseInt(page) - 1) * parseInt(limit);

  // Get actions with pagination
  const actionsResult = await query(`
    SELECT id, action_type, channel, status, subject, scheduled_at, 
           sent_at, delivery_status, opened_at, clicked_at, replied_at,
           created_at, updated_at
    FROM lead_actions
    WHERE lead_id = $1 AND user_id = $2
    ORDER BY created_at DESC
    LIMIT $3 OFFSET $4
  `, [leadId, req.user.id, parseInt(limit), offset]);

  // Get total count
  const countResult = await query(
    'SELECT COUNT(*) as total FROM lead_actions WHERE lead_id = $1 AND user_id = $2',
    [leadId, req.user.id]
  );

  const total = parseInt(countResult.rows[0].total);
  const pages = Math.ceil(total / parseInt(limit));

  res.json({
    actions: actionsResult.rows,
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
async function validateActionParameters(action, parameters, user) {
  switch (action) {
    case 'send-email':
      if (!parameters.template_id && !parameters.subject) {
        throw new ValidationError('Email action requires template_id or subject');
      }
      // Check email quota
      const emailQuotaExceeded = await require('../middleware/auth').checkQuota(user.id, 'emails');
      if (emailQuotaExceeded) {
        throw new ValidationError('Daily email quota exceeded');
      }
      break;

    case 'add-to-sequence':
      if (!parameters.sequence_id) {
        throw new ValidationError('Sequence action requires sequence_id');
      }
      // Verify sequence exists
      const sequenceResult = await query(
        'SELECT id FROM outreach_sequences WHERE id = $1 AND (user_id = $2 OR user_id IS NULL)',
        [parameters.sequence_id, user.id]
      );
      if (sequenceResult.rows.length === 0) {
        throw new ValidationError('Sequence not found');
      }
      break;

    case 'book-meeting':
      if (!parameters.calendar_link && !parameters.meeting_time) {
        throw new ValidationError('Meeting action requires calendar_link or meeting_time');
      }
      break;
  }
}

async function handleSendEmailAction(actionData, parameters, lead) {
  // Set channel and prepare email data
  actionData.channel = 'email';
  actionData.subject = parameters.subject || 'Regarding your business';
  
  // Apply personalization
  const personalizedSubject = applyPersonalization(actionData.subject, lead, parameters.personalization);
  const personalizedBody = applyPersonalization(parameters.body || '', lead, parameters.personalization);
  
  actionData.subject = personalizedSubject;
  actionData.body = personalizedBody;
  actionData.personalization_data = JSON.stringify(parameters.personalization || {});

  // Save action
  await query(`
    INSERT INTO lead_actions (id, lead_id, user_id, action_type, channel, status, subject, body, 
                            personalization_data, scheduled_at, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
  `, [
    actionData.id, actionData.lead_id, actionData.user_id, actionData.action_type,
    actionData.channel, actionData.status, actionData.subject, actionData.body,
    actionData.personalization_data, actionData.scheduled_at
  ]);

  // Queue the email sending job
  await addJob('outreach', {
    actionId: actionData.id,
    type: 'send-email',
    leadId: actionData.lead_id,
    userId: actionData.user_id,
    subject: personalizedSubject,
    body: personalizedBody,
    recipientEmail: lead.email
  }, {
    delay: Math.max(0, actionData.scheduled_at.getTime() - Date.now())
  });
}

async function handleAddToSequenceAction(actionData, parameters, lead) {
  // Get sequence details
  const sequenceResult = await query(
    'SELECT * FROM outreach_sequences WHERE id = $1',
    [parameters.sequence_id]
  );
  
  const sequence = sequenceResult.rows[0];
  const steps = sequence.steps;
  
  // Save action
  actionData.sequence_id = parameters.sequence_id;
  await query(`
    INSERT INTO lead_actions (id, lead_id, user_id, sequence_id, action_type, status, scheduled_at, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
  `, [
    actionData.id, actionData.lead_id, actionData.user_id, actionData.sequence_id,
    actionData.action_type, actionData.status, actionData.scheduled_at
  ]);

  // Schedule sequence steps
  const startDelay = parameters.start_delay_hours || 0;
  
  for (const step of steps) {
    const stepDelay = startDelay + step.delay_hours;
    const stepScheduledAt = new Date(Date.now() + stepDelay * 60 * 60 * 1000);
    
    await addJob('outreach', {
      actionId: actionData.id,
      type: 'sequence-step',
      leadId: actionData.lead_id,
      userId: actionData.user_id,
      step: step,
      sequenceId: parameters.sequence_id
    }, {
      delay: stepDelay * 60 * 60 * 1000
    });
  }
}

async function handleBookMeetingAction(actionData, parameters, lead) {
  actionData.channel = 'meeting';
  
  await query(`
    INSERT INTO lead_actions (id, lead_id, user_id, action_type, channel, status, 
                            external_data, scheduled_at, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
  `, [
    actionData.id, actionData.lead_id, actionData.user_id, actionData.action_type,
    actionData.channel, actionData.status, JSON.stringify(parameters),
    actionData.scheduled_at
  ]);

  // Queue calendar booking job
  await addJob('outreach', {
    actionId: actionData.id,
    type: 'book-meeting',
    leadId: actionData.lead_id,
    userId: actionData.user_id,
    meetingDetails: parameters
  });
}

async function handleAddNoteAction(actionData, parameters, lead, userId) {
  // Update lead with note
  await query(`
    UPDATE leads 
    SET notes = COALESCE(notes, '') || $1 || $2,
        updated_at = NOW()
    WHERE id = $3 AND user_id = $4
  `, [
    (lead.notes ? '\n\n' : ''),
    parameters.note || 'Note added',
    lead.id,
    userId
  ]);

  // Don't create a separate action record for notes, just update the lead
}

async function handleMarkContactAction(actionData, action, lead, userId) {
  const newStatus = action === 'mark-contacted' ? 'contacted' : 'do_not_contact';
  
  // Update lead contact status
  await query(`
    UPDATE leads 
    SET contact_status = $1,
        last_contacted_at = CASE WHEN $1 = 'contacted' THEN NOW() ELSE last_contacted_at END,
        updated_at = NOW()
    WHERE id = $2 AND user_id = $3
  `, [newStatus, lead.id, userId]);

  // Create audit log
  await query(`
    INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
    VALUES ($1, 'lead', $2, $3, $4, $5)
  `, [
    userId,
    lead.id,
    action,
    JSON.stringify({ old_status: lead.contact_status, new_status: newStatus }),
    null
  ]);
}

function applyPersonalization(text, lead, personalization = {}) {
  let result = text;
  
  // Basic lead tokens
  const tokens = {
    first_name: lead.first_name || 'there',
    last_name: lead.last_name || '',
    full_name: lead.full_name,
    company: lead.company,
    title: lead.title || 'team member',
    location: lead.location || '',
    industry: lead.industry || ''
  };
  
  // Add custom personalization
  Object.assign(tokens, personalization);
  
  // Replace tokens
  Object.entries(tokens).forEach(([token, value]) => {
    const regex = new RegExp(`{${token}}`, 'gi');
    result = result.replace(regex, value || '');
  });
  
  return result;
}

module.exports = router;
