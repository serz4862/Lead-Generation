const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const { query } = require('../database/connection');
const { asyncHandler, ValidationError } = require('../middleware/errorHandler');
const logger = require('../utils/logger');

const router = express.Router();

// Generate API key
function generateApiKey() {
  return 'lf_' + Math.random().toString(36).substring(2, 15) + 
         Math.random().toString(36).substring(2, 15) + 
         Date.now().toString(36);
}

// Register new user
router.post('/register', [
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 8 }).matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/),
  body('first_name').trim().isLength({ min: 1, max: 100 }),
  body('last_name').trim().isLength({ min: 1, max: 100 }),
  body('company').optional().trim().isLength({ max: 255 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { email, password, first_name, last_name, company, phone } = req.body;

  // Check if user already exists
  const existingUser = await query(
    'SELECT id FROM users WHERE email = $1',
    [email]
  );

  if (existingUser.rows.length > 0) {
    return res.status(409).json({
      error: 'user_exists',
      message: 'User with this email already exists'
    });
  }

  // Hash password
  const salt = await bcrypt.genSalt(10);
  const password_hash = await bcrypt.hash(password, salt);

  // Generate API key
  const api_key = generateApiKey();

  // Create user
  const result = await query(`
    INSERT INTO users (email, password_hash, first_name, last_name, company, phone, api_key)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    RETURNING id, email, first_name, last_name, company, subscription_tier, api_key, created_at
  `, [email, password_hash, first_name, last_name, company, phone, api_key]);

  const user = result.rows[0];

  // Generate JWT
  const token = jwt.sign(
    { userId: user.id, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

  // Initialize subscription usage for current month
  const now = new Date();
  const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  await query(`
    INSERT INTO subscription_usage (user_id, period_start, period_end)
    VALUES ($1, $2, $3)
  `, [user.id, periodStart, periodEnd]);

  logger.business('User registered', { userId: user.id, email: user.email });

  res.status(201).json({
    message: 'User registered successfully',
    user: {
      id: user.id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      company: user.company,
      subscription_tier: user.subscription_tier,
      created_at: user.created_at
    },
    api_key: user.api_key,
    token
  });
}));

// Login user
router.post('/login', [
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 1 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { email, password } = req.body;

  // Find user
  const result = await query(
    'SELECT * FROM users WHERE email = $1',
    [email]
  );

  if (result.rows.length === 0) {
    logger.security('Failed login attempt', { email, ip: req.ip });
    return res.status(401).json({
      error: 'invalid_credentials',
      message: 'Invalid email or password'
    });
  }

  const user = result.rows[0];

  // Check password
  const isValidPassword = await bcrypt.compare(password, user.password_hash);
  if (!isValidPassword) {
    logger.security('Failed login attempt', { email, ip: req.ip });
    return res.status(401).json({
      error: 'invalid_credentials',
      message: 'Invalid email or password'
    });
  }

  // Check if account is active
  if (user.subscription_status !== 'active') {
    return res.status(403).json({
      error: 'account_inactive',
      message: 'Account is not active'
    });
  }

  // Generate JWT
  const token = jwt.sign(
    { userId: user.id, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

  // Update last login
  await query(
    'UPDATE users SET last_login_at = NOW() WHERE id = $1',
    [user.id]
  );

  logger.business('User logged in', { userId: user.id, email: user.email });

  res.json({
    message: 'Login successful',
    user: {
      id: user.id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      company: user.company,
      subscription_tier: user.subscription_tier,
      last_login_at: new Date().toISOString()
    },
    token
  });
}));

// Refresh token
router.post('/refresh', asyncHandler(async (req, res) => {
  const authHeader = req.headers.authorization;
  
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'unauthorized',
      message: 'Bearer token required'
    });
  }

  const token = authHeader.substring(7);

  try {
    // Verify token (even if expired)
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { ignoreExpiration: true });
    
    // Check if user still exists and is active
    const result = await query(
      'SELECT id, email, subscription_status FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (result.rows.length === 0 || result.rows[0].subscription_status !== 'active') {
      return res.status(401).json({
        error: 'unauthorized',
        message: 'User not found or inactive'
      });
    }

    const user = result.rows[0];

    // Generate new token
    const newToken = jwt.sign(
      { userId: user.id, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    res.json({
      message: 'Token refreshed successfully',
      token: newToken
    });
  } catch (error) {
    return res.status(401).json({
      error: 'unauthorized',
      message: 'Invalid token'
    });
  }
}));

// Get current user profile
router.get('/me', require('../middleware/auth').authenticate, asyncHandler(async (req, res) => {
  const result = await query(`
    SELECT u.*, 
           su.leads_found, 
           su.enrichments_performed, 
           su.emails_sent, 
           su.api_calls,
           su.period_start,
           su.period_end
    FROM users u
    LEFT JOIN subscription_usage su ON u.id = su.user_id 
    AND su.period_start = date_trunc('month', CURRENT_DATE)
    WHERE u.id = $1
  `, [req.user.id]);

  const user = result.rows[0];

  res.json({
    user: {
      id: user.id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      company: user.company,
      phone: user.phone,
      subscription_tier: user.subscription_tier,
      subscription_status: user.subscription_status,
      email_verified: user.email_verified,
      last_login_at: user.last_login_at,
      created_at: user.created_at
    },
    usage: {
      current_period: {
        start: user.period_start,
        end: user.period_end
      },
      leads_found: user.leads_found || 0,
      enrichments_performed: user.enrichments_performed || 0,
      emails_sent: user.emails_sent || 0,
      api_calls: user.api_calls || 0
    },
    limits: req.user.limits
  });
}));

// Update user profile
router.put('/me', [
  require('../middleware/auth').authenticate,
  body('first_name').optional().trim().isLength({ min: 1, max: 100 }),
  body('last_name').optional().trim().isLength({ min: 1, max: 100 }),
  body('company').optional().trim().isLength({ max: 255 }),
  body('phone').optional().trim().isLength({ max: 50 })
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { first_name, last_name, company, phone } = req.body;
  const updates = {};
  const values = [req.user.id];
  let query_parts = [];
  let valueIndex = 2;

  if (first_name !== undefined) {
    updates.first_name = first_name;
    query_parts.push(`first_name = $${valueIndex++}`);
    values.push(first_name);
  }
  if (last_name !== undefined) {
    updates.last_name = last_name;
    query_parts.push(`last_name = $${valueIndex++}`);
    values.push(last_name);
  }
  if (company !== undefined) {
    updates.company = company;
    query_parts.push(`company = $${valueIndex++}`);
    values.push(company);
  }
  if (phone !== undefined) {
    updates.phone = phone;
    query_parts.push(`phone = $${valueIndex++}`);
    values.push(phone);
  }

  if (query_parts.length === 0) {
    return res.status(400).json({
      error: 'no_updates',
      message: 'No valid fields to update'
    });
  }

  const updateQuery = `
    UPDATE users 
    SET ${query_parts.join(', ')}, updated_at = NOW()
    WHERE id = $1
    RETURNING id, email, first_name, last_name, company, phone, updated_at
  `;

  const result = await query(updateQuery, values);
  const user = result.rows[0];

  logger.business('User profile updated', { userId: user.id, updates });

  res.json({
    message: 'Profile updated successfully',
    user
  });
}));

// Regenerate API key
router.post('/regenerate-api-key', require('../middleware/auth').authenticate, asyncHandler(async (req, res) => {
  const newApiKey = generateApiKey();

  await query(
    'UPDATE users SET api_key = $1, updated_at = NOW() WHERE id = $2',
    [newApiKey, req.user.id]
  );

  logger.security('API key regenerated', { userId: req.user.id });

  res.json({
    message: 'API key regenerated successfully',
    api_key: newApiKey
  });
}));

module.exports = router;
