const express = require('express');
const { body, validationResult } = require('express-validator');
const { asyncHandler, ValidationError } = require('../middleware/errorHandler');
const gdprService = require('../compliance/gdprService');
const logger = require('../utils/logger');

const router = express.Router();

// Right to be Forgotten (Article 17 GDPR)
router.post('/erasure', [
  body('email').isEmail().normalizeEmail(),
  body('reason').optional().isString().isLength({ max: 500 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { email, reason } = req.body;

  try {
    const result = await gdprService.rightToBeForgotten(email, req.user.id, reason);

    res.json({
      message: 'Data erasure request processed successfully',
      erasure_id: result.erasure_id,
      actions_taken: result.actions_taken,
      processed_at: result.requested_at
    });
  } catch (error) {
    logger.error('GDPR erasure request failed:', error);
    res.status(500).json({
      error: 'erasure_failed',
      message: 'Failed to process data erasure request'
    });
  }
}));

// Data Subject Access Request (Article 15 GDPR)
router.post('/access', [
  body('email').isEmail().normalizeEmail(),
  body('format').optional().isIn(['json', 'csv'])
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { email, format = 'json' } = req.body;

  try {
    const result = await gdprService.dataSubjectAccessRequest(email, req.user.id, format);

    res.json({
      message: 'Data access request processed successfully',
      request_id: result.request_id,
      data: result.data,
      data_sources: result.data_sources,
      retention_info: result.retention_info,
      generated_at: result.requested_at
    });
  } catch (error) {
    logger.error('GDPR access request failed:', error);
    res.status(500).json({
      error: 'access_failed',
      message: 'Failed to process data access request'
    });
  }
}));

// Consent Management
router.post('/consent', [
  body('email').isEmail().normalizeEmail(),
  body('consent_type').isIn(['marketing', 'analytics', 'necessary']),
  body('granted').isBoolean()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { email, consent_type, granted } = req.body;
  const ipAddress = req.ip;
  const userAgent = req.get('User-Agent');

  try {
    const result = await gdprService.recordConsent(email, consent_type, granted, ipAddress, userAgent);

    res.json({
      message: 'Consent recorded successfully',
      consent_id: result.consent_id,
      recorded_at: result.recorded_at
    });
  } catch (error) {
    logger.error('Consent recording failed:', error);
    res.status(500).json({
      error: 'consent_failed',
      message: 'Failed to record consent'
    });
  }
}));

// Opt-out Management
router.post('/opt-out', [
  body('email').isEmail().normalizeEmail(),
  body('type').optional().isIn(['all', 'marketing', 'newsletters']),
  body('reason').optional().isString().isLength({ max: 500 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { email, type = 'all', reason = 'user_request' } = req.body;

  try {
    const result = await gdprService.handleOptOut(email, type, reason);

    res.json({
      message: 'Opt-out processed successfully',
      opt_out_id: result.opt_out_id,
      leads_affected: result.leads_affected,
      processed_at: result.processed_at
    });
  } catch (error) {
    logger.error('Opt-out processing failed:', error);
    res.status(500).json({
      error: 'opt_out_failed',
      message: 'Failed to process opt-out request'
    });
  }
}));

// Data Retention Policy Enforcement (Admin only)
router.post('/retention/enforce', asyncHandler(async (req, res) => {
  // Check if user has admin privileges (you might want to add role-based auth)
  if (req.user.subscription_tier !== 'scale') { // Simplified admin check
    return res.status(403).json({
      error: 'insufficient_privileges',
      message: 'Admin privileges required'
    });
  }

  try {
    const result = await gdprService.enforceRetentionPolicies();

    res.json({
      message: 'Data retention policies enforced successfully',
      enforcement_id: result.enforcement_id,
      total_deleted: result.total_deleted,
      tables_processed: result.tables_processed,
      enforced_at: result.timestamp
    });
  } catch (error) {
    logger.error('Retention policy enforcement failed:', error);
    res.status(500).json({
      error: 'retention_failed',
      message: 'Failed to enforce retention policies'
    });
  }
}));

// Get Retention Information
router.get('/retention/info', asyncHandler(async (req, res) => {
  const retentionInfo = gdprService.getRetentionInfo();
  
  res.json({
    retention_policies: retentionInfo.retention_policies,
    data_categories: retentionInfo.data_categories,
    legal_basis: retentionInfo.legal_basis
  });
}));

// GDPR Compliance Report (Admin only)
router.get('/report', asyncHandler(async (req, res) => {
  // Check if user has admin privileges
  if (req.user.subscription_tier !== 'scale') { // Simplified admin check
    return res.status(403).json({
      error: 'insufficient_privileges',
      message: 'Admin privileges required'
    });
  }

  try {
    const report = await gdprService.generateComplianceReport();

    res.json(report);
  } catch (error) {
    logger.error('GDPR compliance report generation failed:', error);
    res.status(500).json({
      error: 'report_failed',
      message: 'Failed to generate compliance report'
    });
  }
}));

// Public unsubscribe endpoint (no auth required)
router.get('/unsubscribe/:actionId', asyncHandler(async (req, res) => {
  const { actionId } = req.params;

  try {
    // Get lead email from action
    const actionResult = await query(`
      SELECT l.email, la.lead_id
      FROM lead_actions la
      JOIN leads l ON la.lead_id = l.id
      WHERE la.id = $1
    `, [actionId]);

    if (actionResult.rows.length === 0) {
      return res.status(404).send(`
        <html>
          <body style="font-family: Arial, sans-serif; text-align: center; padding: 50px;">
            <h2>Link Not Found</h2>
            <p>This unsubscribe link is invalid or has expired.</p>
          </body>
        </html>
      `);
    }

    const { email } = actionResult.rows[0];
    
    // Process opt-out
    await gdprService.handleOptOut(email, 'all', 'unsubscribe_link');

    // Return confirmation page
    res.send(`
      <html>
        <body style="font-family: Arial, sans-serif; text-align: center; padding: 50px;">
          <h2>Successfully Unsubscribed</h2>
          <p>You have been successfully unsubscribed from all communications.</p>
          <p>Email: ${email}</p>
          <p>If you have any questions, please contact support@leadforge.ai</p>
        </body>
      </html>
    `);

  } catch (error) {
    logger.error('Unsubscribe processing failed:', error);
    res.status(500).send(`
      <html>
        <body style="font-family: Arial, sans-serif; text-align: center; padding: 50px;">
          <h2>Error</h2>
          <p>We encountered an error processing your unsubscribe request.</p>
          <p>Please contact support@leadforge.ai for assistance.</p>
        </body>
      </html>
    `);
  }
}));

// Track email opens (no auth required)
router.get('/track/open/:actionId', asyncHandler(async (req, res) => {
  const { actionId } = req.params;

  try {
    // Update action with open tracking
    await query(`
      UPDATE lead_actions 
      SET opened_at = COALESCE(opened_at, NOW()),
          external_data = COALESCE(external_data, '{}'::jsonb) || '{"opened": true, "ip": "${req.ip}"}'::jsonb
      WHERE id = $1
    `, [actionId]);

    // Return 1x1 transparent pixel
    const pixel = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64'
    );

    res.set({
      'Content-Type': 'image/png',
      'Content-Length': pixel.length,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Pragma': 'no-cache'
    });

    res.send(pixel);
  } catch (error) {
    logger.error('Email open tracking failed:', error);
    // Still return pixel even if tracking fails
    const pixel = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64'
    );
    res.set('Content-Type', 'image/png');
    res.send(pixel);
  }
}));

module.exports = router;
