const express = require('express');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const { query } = require('../database/connection');
const { asyncHandler, ValidationError, NotFoundError } = require('../middleware/errorHandler');
const { body, validationResult, param } = require('express-validator');
const logger = require('../utils/logger');

const router = express.Router();

// Connect a new integration
router.post('/connect', [
  body('provider').isIn(['google', 'linkedin', 'microsoft', 'clearbit', 'hunter', 'sendgrid', 'twilio']),
  body('auth_type').isIn(['oauth2', 'api_key']),
  body('credentials').isObject()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { provider, auth_type, credentials, scopes = [] } = req.body;

  // Encrypt credentials
  const encryptedCredentials = encryptCredentials(JSON.stringify(credentials));

  const integrationId = uuidv4();

  // Check if integration already exists
  const existingIntegration = await query(
    'SELECT id FROM integrations WHERE user_id = $1 AND provider = $2',
    [req.user.id, provider]
  );

  if (existingIntegration.rows.length > 0) {
    // Update existing integration
    const result = await query(`
      UPDATE integrations
      SET auth_type = $1, credentials = $2, scopes = $3, status = 'connected',
          last_used_at = NOW(), updated_at = NOW()
      WHERE user_id = $4 AND provider = $5
      RETURNING id, provider, status, created_at, updated_at
    `, [auth_type, encryptedCredentials, scopes, req.user.id, provider]);

    const integration = result.rows[0];

    logger.business('Integration updated', {
      userId: req.user.id,
      provider,
      integrationId: integration.id
    });

    return res.json({
      integration_id: integration.id,
      provider,
      status: integration.status,
      connected_at: integration.updated_at,
      features: getProviderFeatures(provider)
    });
  }

  // Create new integration
  const result = await query(`
    INSERT INTO integrations (id, user_id, provider, auth_type, credentials, scopes, status)
    VALUES ($1, $2, $3, $4, $5, $6, 'connected')
    RETURNING *
  `, [integrationId, req.user.id, provider, auth_type, encryptedCredentials, scopes]);

  const integration = result.rows[0];

  logger.business('Integration connected', {
    userId: req.user.id,
    provider,
    integrationId
  });

  res.status(201).json({
    integration_id: integrationId,
    provider,
    status: 'connected',
    connected_at: integration.created_at,
    features: getProviderFeatures(provider)
  });
}));

// List connected integrations
router.get('/', asyncHandler(async (req, res) => {
  const result = await query(`
    SELECT id, provider, status, created_at, last_used_at, scopes
    FROM integrations
    WHERE user_id = $1
    ORDER BY created_at DESC
  `, [req.user.id]);

  const integrations = result.rows.map(integration => ({
    integration_id: integration.id,
    provider: integration.provider,
    status: integration.status,
    connected_at: integration.created_at,
    last_used: integration.last_used_at,
    features: getProviderFeatures(integration.provider)
  }));

  res.json({ integrations });
}));

// Get integration details
router.get('/:integrationId', [
  param('integrationId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { integrationId } = req.params;

  const result = await query(`
    SELECT id, provider, status, created_at, last_used_at, scopes, expires_at
    FROM integrations
    WHERE id = $1 AND user_id = $2
  `, [integrationId, req.user.id]);

  if (result.rows.length === 0) {
    throw new NotFoundError(`Integration with ID '${integrationId}' not found`);
  }

  const integration = result.rows[0];

  res.json({
    integration_id: integration.id,
    provider: integration.provider,
    status: integration.status,
    connected_at: integration.created_at,
    last_used: integration.last_used_at,
    expires_at: integration.expires_at,
    features: getProviderFeatures(integration.provider)
  });
}));

// Disconnect integration
router.delete('/:integrationId', [
  param('integrationId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { integrationId } = req.params;

  const result = await query(
    'DELETE FROM integrations WHERE id = $1 AND user_id = $2 RETURNING provider',
    [integrationId, req.user.id]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError(`Integration with ID '${integrationId}' not found`);
  }

  const provider = result.rows[0].provider;

  logger.business('Integration disconnected', {
    userId: req.user.id,
    provider,
    integrationId
  });

  res.status(204).send();
}));

// Test integration connection
router.post('/:integrationId/test', [
  param('integrationId').isUUID()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { integrationId } = req.params;

  const result = await query(`
    SELECT provider, credentials, status
    FROM integrations
    WHERE id = $1 AND user_id = $2
  `, [integrationId, req.user.id]);

  if (result.rows.length === 0) {
    throw new NotFoundError(`Integration with ID '${integrationId}' not found`);
  }

  const integration = result.rows[0];

  if (integration.status !== 'connected') {
    return res.status(400).json({
      error: 'integration_not_connected',
      message: 'Integration is not in connected status'
    });
  }

  // Decrypt credentials and test connection
  try {
    const credentials = JSON.parse(decryptCredentials(integration.credentials));
    const testResult = await testProviderConnection(integration.provider, credentials);

    // Update last used timestamp
    await query(
      'UPDATE integrations SET last_used_at = NOW() WHERE id = $1',
      [integrationId]
    );

    res.json({
      status: testResult.success ? 'success' : 'failed',
      message: testResult.message,
      details: testResult.details
    });
  } catch (error) {
    logger.error('Integration test failed:', error);
    
    // Mark integration as error
    await query(
      'UPDATE integrations SET status = $1 WHERE id = $2',
      ['error', integrationId]
    );

    res.status(500).json({
      status: 'failed',
      message: 'Integration test failed',
      error: error.message
    });
  }
}));

// Helper functions
function encryptCredentials(text) {
  const algorithm = 'aes-256-gcm';
  const key = Buffer.from(process.env.ENCRYPTION_KEY || 'your-32-character-encryption-key!!', 'utf8');
  const iv = crypto.randomBytes(16);
  
  const cipher = crypto.createCipher(algorithm, key);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  
  return iv.toString('hex') + ':' + encrypted;
}

function decryptCredentials(encryptedText) {
  const algorithm = 'aes-256-gcm';
  const key = Buffer.from(process.env.ENCRYPTION_KEY || 'your-32-character-encryption-key!!', 'utf8');
  
  const textParts = encryptedText.split(':');
  const iv = Buffer.from(textParts.shift(), 'hex');
  const encryptedData = textParts.join(':');
  
  const decipher = crypto.createDecipher(algorithm, key);
  let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  
  return decrypted;
}

function getProviderFeatures(provider) {
  const features = {
    google: ['search', 'custom_search', 'calendar'],
    linkedin: ['profile_search', 'messaging', 'connections'],
    microsoft: ['calendar', 'email', 'contacts'],
    clearbit: ['enrichment', 'prospector', 'reveal'],
    hunter: ['email_finder', 'email_verifier', 'domain_search'],
    sendgrid: ['email_delivery', 'templates', 'analytics'],
    twilio: ['sms', 'whatsapp', 'voice']
  };
  
  return features[provider] || [];
}

async function testProviderConnection(provider, credentials) {
  // This would contain actual API testing logic for each provider
  // For now, return a mock success response
  
  try {
    switch (provider) {
      case 'clearbit':
        // Test Clearbit API
        if (!credentials.api_key) {
          throw new Error('API key required for Clearbit');
        }
        // Mock API call
        return { success: true, message: 'Clearbit connection successful' };
        
      case 'hunter':
        // Test Hunter.io API
        if (!credentials.api_key) {
          throw new Error('API key required for Hunter.io');
        }
        // Mock API call
        return { success: true, message: 'Hunter.io connection successful' };
        
      case 'sendgrid':
        // Test SendGrid API
        if (!credentials.api_key) {
          throw new Error('API key required for SendGrid');
        }
        // Mock API call
        return { success: true, message: 'SendGrid connection successful' };
        
      default:
        return { success: true, message: `${provider} connection test not implemented` };
    }
  } catch (error) {
    return { 
      success: false, 
      message: `Connection test failed: ${error.message}`,
      details: { error: error.message }
    };
  }
}

module.exports = router;
