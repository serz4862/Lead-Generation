const jwt = require('jsonwebtoken');
const { query } = require('../database/connection');
const logger = require('../utils/logger');

const SUBSCRIPTION_LIMITS = {
  free: {
    max_leads_per_month: 50,
    max_enrichments_per_month: 50,
    max_emails_per_day: 10,
    max_api_calls_per_minute: 10
  },
  starter: {
    max_leads_per_month: 1000,
    max_enrichments_per_month: 1000,
    max_emails_per_day: 100,
    max_api_calls_per_minute: 100
  },
  pro: {
    max_leads_per_month: 10000,
    max_enrichments_per_month: 10000,
    max_emails_per_day: 500,
    max_api_calls_per_minute: 500
  },
  scale: {
    max_leads_per_month: 50000,
    max_enrichments_per_month: 50000,
    max_emails_per_day: 2000,
    max_api_calls_per_minute: 1000
  }
};

async function authenticate(req, res, next) {
  try {
    const apiKey = req.headers['x-api-key'];
    const authHeader = req.headers.authorization;

    if (!apiKey && !authHeader) {
      return res.status(401).json({
        error: 'unauthorized',
        message: 'API key or JWT token required'
      });
    }

    let user;

    // Try API key authentication first
    if (apiKey) {
      const result = await query(
        'SELECT * FROM users WHERE api_key = $1 AND subscription_status = $2',
        [apiKey, 'active']
      );

      if (result.rows.length === 0) {
        return res.status(401).json({
          error: 'unauthorized',
          message: 'Invalid API key'
        });
      }

      user = result.rows[0];
    }
    // Try JWT authentication
    else if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        
        const result = await query(
          'SELECT * FROM users WHERE id = $1 AND subscription_status = $2',
          [decoded.userId, 'active']
        );

        if (result.rows.length === 0) {
          return res.status(401).json({
            error: 'unauthorized',
            message: 'User not found or inactive'
          });
        }

        user = result.rows[0];
      } catch (jwtError) {
        return res.status(401).json({
          error: 'unauthorized',
          message: 'Invalid or expired token'
        });
      }
    }

    // Check rate limits
    const rateLimitExceeded = await checkRateLimit(user.id, req.path);
    if (rateLimitExceeded) {
      return res.status(429).json({
        error: 'rate_limit_exceeded',
        message: `Rate limit of ${SUBSCRIPTION_LIMITS[user.subscription_tier].max_api_calls_per_minute} requests per minute exceeded`,
        details: {
          limit: SUBSCRIPTION_LIMITS[user.subscription_tier].max_api_calls_per_minute,
          window: '1 minute',
          reset_at: new Date(Date.now() + 60000).toISOString()
        }
      });
    }

    // Add user info to request
    req.user = {
      id: user.id,
      email: user.email,
      subscription_tier: user.subscription_tier,
      subscription_status: user.subscription_status,
      limits: SUBSCRIPTION_LIMITS[user.subscription_tier]
    };

    // Update last login
    await query(
      'UPDATE users SET last_login_at = NOW() WHERE id = $1',
      [user.id]
    );

    next();
  } catch (error) {
    logger.error('Authentication error:', error);
    res.status(500).json({
      error: 'internal_error',
      message: 'Authentication failed'
    });
  }
}

async function checkRateLimit(userId, endpoint) {
  try {
    const windowStart = new Date();
    windowStart.setSeconds(0, 0); // Start of current minute

    // Check current rate limit
    const result = await query(`
      INSERT INTO rate_limits (user_id, endpoint, window_start, request_count)
      VALUES ($1, $2, $3, 1)
      ON CONFLICT (user_id, endpoint, window_start)
      DO UPDATE SET request_count = rate_limits.request_count + 1
      RETURNING request_count
    `, [userId, endpoint, windowStart]);

    const requestCount = result.rows[0].request_count;
    
    // Get user's subscription tier to check limits
    const userResult = await query(
      'SELECT subscription_tier FROM users WHERE id = $1',
      [userId]
    );
    
    const tier = userResult.rows[0]?.subscription_tier || 'free';
    const limit = SUBSCRIPTION_LIMITS[tier].max_api_calls_per_minute;

    return requestCount > limit;
  } catch (error) {
    logger.error('Rate limit check error:', error);
    return false; // Don't block on error
  }
}

async function checkQuota(userId, quotaType) {
  try {
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1); // Start of month
    const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0); // End of month

    // Get or create current period usage
    const usageResult = await query(`
      INSERT INTO subscription_usage (user_id, period_start, period_end)
      VALUES ($1, $2, $3)
      ON CONFLICT (user_id, period_start)
      DO NOTHING
      RETURNING *
    `, [userId, periodStart, periodEnd]);

    // Get current usage
    const currentUsage = await query(`
      SELECT * FROM subscription_usage
      WHERE user_id = $1 AND period_start = $2
    `, [userId, periodStart]);

    const usage = currentUsage.rows[0];
    
    // Get user's subscription tier
    const userResult = await query(
      'SELECT subscription_tier FROM users WHERE id = $1',
      [userId]
    );
    
    const tier = userResult.rows[0]?.subscription_tier || 'free';
    const limits = SUBSCRIPTION_LIMITS[tier];

    // Check specific quota
    switch (quotaType) {
      case 'leads':
        return usage.leads_found >= limits.max_leads_per_month;
      case 'enrichments':
        return usage.enrichments_performed >= limits.max_enrichments_per_month;
      case 'emails':
        const today = new Date().toDateString();
        const emailsToday = await query(`
          SELECT COUNT(*) as count FROM lead_actions
          WHERE user_id = $1 AND action_type = 'send-email'
          AND DATE(created_at) = $2
        `, [userId, today]);
        return parseInt(emailsToday.rows[0].count) >= limits.max_emails_per_day;
      default:
        return false;
    }
  } catch (error) {
    logger.error('Quota check error:', error);
    return false; // Don't block on error
  }
}

async function incrementUsage(userId, usageType, amount = 1) {
  try {
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);

    const field = `${usageType}_${usageType === 'leads' ? 'found' : 
                   usageType === 'enrichments' ? 'performed' : 'sent'}`;

    await query(`
      INSERT INTO subscription_usage (user_id, period_start, period_end, ${field})
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (user_id, period_start)
      DO UPDATE SET ${field} = subscription_usage.${field} + $4
    `, [userId, periodStart, periodEnd, amount]);
  } catch (error) {
    logger.error('Usage increment error:', error);
  }
}

// Middleware to check quotas
function requireQuota(quotaType) {
  return async (req, res, next) => {
    try {
      const exceeded = await checkQuota(req.user.id, quotaType);
      
      if (exceeded) {
        const limits = SUBSCRIPTION_LIMITS[req.user.subscription_tier];
        
        return res.status(402).json({
          error: 'quota_exceeded',
          message: `Monthly ${quotaType} quota exceeded. Upgrade subscription to continue.`,
          details: {
            quota_type: quotaType,
            current_tier: req.user.subscription_tier,
            limit: limits[`max_${quotaType}_per_month`] || limits[`max_${quotaType}_per_day`],
            upgrade_url: `${process.env.FRONTEND_URL}/billing/upgrade`
          }
        });
      }
      
      next();
    } catch (error) {
      logger.error('Quota middleware error:', error);
      next();
    }
  };
}

module.exports = {
  authenticate,
  checkRateLimit,
  checkQuota,
  incrementUsage,
  requireQuota,
  SUBSCRIPTION_LIMITS
};
