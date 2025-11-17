import jwt from 'jsonwebtoken';
import { Request, Response, NextFunction } from 'express';
import { query } from '../database/connection';
import logger from '../utils/logger';
import { SubscriptionTier, SubscriptionLimits, User } from '../types';

export const SUBSCRIPTION_LIMITS: Record<SubscriptionTier, SubscriptionLimits> = {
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

interface JWTPayload {
  userId: string;
  email: string;
  iat: number;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  user: {
    id: string;
    email: string;
    subscription_tier: SubscriptionTier;
    subscription_status: string;
    limits: SubscriptionLimits;
  };
}

/**
 * Authentication middleware
 * Supports both JWT tokens and API keys
 */
export async function authenticate(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const apiKey = req.headers['x-api-key'] as string;
    const authHeader = req.headers.authorization;

    if (!apiKey && !authHeader) {
      res.status(401).json({
        error: 'unauthorized',
        message: 'API key or JWT token required'
      });
      return;
    }

    let user: User | null = null;

    // Try API key authentication first
    if (apiKey) {
      const result = await query<User>(
        'SELECT * FROM users WHERE api_key = $1 AND subscription_status = $2',
        [apiKey, 'active']
      );

      if (result.rows.length === 0) {
        res.status(401).json({
          error: 'unauthorized',
          message: 'Invalid API key'
        });
        return;
      }

      user = result.rows[0];
    }
    // Try JWT authentication
    else if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET!) as JWTPayload;
        
        const result = await query<User>(
          'SELECT * FROM users WHERE id = $1 AND subscription_status = $2',
          [decoded.userId, 'active']
        );

        if (result.rows.length === 0) {
          res.status(401).json({
            error: 'unauthorized',
            message: 'User not found or inactive'
          });
          return;
        }

        user = result.rows[0];
      } catch (jwtError: any) {
        res.status(401).json({
          error: 'unauthorized',
          message: 'Invalid or expired token'
        });
        return;
      }
    }

    if (!user) {
      res.status(401).json({
        error: 'unauthorized',
        message: 'Authentication failed'
      });
      return;
    }

    // Check rate limits
    const rateLimitExceeded = await checkRateLimit(user.id, req.path);
    if (rateLimitExceeded) {
      res.status(429).json({
        error: 'rate_limit_exceeded',
        message: `Rate limit of ${SUBSCRIPTION_LIMITS[user.subscription_tier].max_api_calls_per_minute} requests per minute exceeded`,
        details: {
          limit: SUBSCRIPTION_LIMITS[user.subscription_tier].max_api_calls_per_minute,
          window: '1 minute',
          reset_at: new Date(Date.now() + 60000).toISOString()
        }
      });
      return;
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
  } catch (error: any) {
    logger.error('Authentication error:', error);
    res.status(500).json({
      error: 'internal_error',
      message: 'Authentication failed'
    });
  }
}

/**
 * Check if user has exceeded rate limits
 */
export async function checkRateLimit(userId: string, endpoint: string): Promise<boolean> {
  try {
    const windowStart = new Date();
    windowStart.setSeconds(0, 0); // Start of current minute

    // Check current rate limit
    const result = await query<{ request_count: number }>(`
      INSERT INTO rate_limits (user_id, endpoint, window_start, request_count)
      VALUES ($1, $2, $3, 1)
      ON CONFLICT (user_id, endpoint, window_start)
      DO UPDATE SET request_count = rate_limits.request_count + 1
      RETURNING request_count
    `, [userId, endpoint, windowStart]);

    const requestCount = result.rows[0].request_count;
    
    // Get user's subscription tier to check limits
    const userResult = await query<{ subscription_tier: SubscriptionTier }>(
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

/**
 * Check if user has exceeded their quota
 */
export async function checkQuota(userId: string, quotaType: 'leads' | 'enrichments' | 'emails'): Promise<boolean> {
  try {
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1); // Start of month
    const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0); // End of month

    // Get or create current period usage
    await query(`
      INSERT INTO subscription_usage (user_id, period_start, period_end)
      VALUES ($1, $2, $3)
      ON CONFLICT (user_id, period_start)
      DO NOTHING
    `, [userId, periodStart, periodEnd]);

    // Get current usage
    const currentUsage = await query<{
      leads_found: number;
      enrichments_performed: number;
      emails_sent: number;
    }>(`
      SELECT * FROM subscription_usage
      WHERE user_id = $1 AND period_start = $2
    `, [userId, periodStart]);

    const usage = currentUsage.rows[0];
    
    // Get user's subscription tier
    const userResult = await query<{ subscription_tier: SubscriptionTier }>(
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
        const today = new Date().toISOString().split('T')[0];
        const emailsToday = await query<{ count: string }>(`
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

/**
 * Increment usage for a specific quota type
 */
export async function incrementUsage(
  userId: string, 
  usageType: 'leads' | 'enrichments' | 'emails', 
  amount: number = 1
): Promise<void> {
  try {
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);

    const fieldMap = {
      leads: 'leads_found',
      enrichments: 'enrichments_performed', 
      emails: 'emails_sent'
    };

    const field = fieldMap[usageType];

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

/**
 * Middleware to check quotas before allowing certain operations
 */
export function requireQuota(quotaType: 'leads' | 'enrichments' | 'emails') {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const exceeded = await checkQuota(req.user.id, quotaType);
      
      if (exceeded) {
        const limits = SUBSCRIPTION_LIMITS[req.user.subscription_tier];
        
        res.status(402).json({
          error: 'quota_exceeded',
          message: `Monthly ${quotaType} quota exceeded. Upgrade subscription to continue.`,
          details: {
            quota_type: quotaType,
            current_tier: req.user.subscription_tier,
            limit: quotaType === 'emails' 
              ? limits.max_emails_per_day 
              : quotaType === 'leads' 
                ? limits.max_leads_per_month 
                : limits.max_enrichments_per_month,
            upgrade_url: `${process.env.FRONTEND_URL}/billing/upgrade`
          }
        });
        return;
      }
      
      next();
    } catch (error) {
      logger.error('Quota middleware error:', error);
      next();
    }
  };
}

export default {
  authenticate,
  checkRateLimit,
  checkQuota,
  incrementUsage,
  requireQuota,
  SUBSCRIPTION_LIMITS
};
