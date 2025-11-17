const express = require('express');
const { query } = require('../database/connection');
const { asyncHandler } = require('../middleware/errorHandler');
const { SUBSCRIPTION_LIMITS } = require('../middleware/auth');
const logger = require('../utils/logger');

const router = express.Router();

// Get current subscription usage
router.get('/usage', asyncHandler(async (req, res) => {
  const now = new Date();
  const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  // Get current period usage
  const usageResult = await query(`
    SELECT * FROM subscription_usage
    WHERE user_id = $1 AND period_start = $2
  `, [req.user.id, periodStart]);

  const usage = usageResult.rows[0] || {
    leads_found: 0,
    enrichments_performed: 0,
    emails_sent: 0,
    api_calls: 0
  };

  // Get today's email count
  const today = new Date().toDateString();
  const todayEmailsResult = await query(`
    SELECT COUNT(*) as count FROM lead_actions
    WHERE user_id = $1 AND action_type = 'send-email'
    AND DATE(created_at) = $2
  `, [req.user.id, today]);

  const todayEmails = parseInt(todayEmailsResult.rows[0].count);

  const limits = SUBSCRIPTION_LIMITS[req.user.subscription_tier];

  res.json({
    tier: req.user.subscription_tier,
    current_period: {
      start: periodStart.toISOString(),
      end: periodEnd.toISOString()
    },
    usage: {
      leads_found: usage.leads_found,
      enrichments_performed: usage.enrichments_performed,
      emails_sent: usage.emails_sent,
      emails_sent_today: todayEmails,
      api_calls: usage.api_calls
    },
    limits: {
      max_leads_per_month: limits.max_leads_per_month,
      max_enrichments_per_month: limits.max_enrichments_per_month,
      max_emails_per_day: limits.max_emails_per_day,
      max_api_calls_per_minute: limits.max_api_calls_per_minute
    },
    percentage_used: {
      leads: Math.min(100, (usage.leads_found / limits.max_leads_per_month) * 100),
      enrichments: Math.min(100, (usage.enrichments_performed / limits.max_enrichments_per_month) * 100),
      emails_today: Math.min(100, (todayEmails / limits.max_emails_per_day) * 100)
    }
  });
}));

// Get subscription details
router.get('/details', asyncHandler(async (req, res) => {
  const userResult = await query(`
    SELECT subscription_tier, subscription_status, stripe_customer_id, created_at
    FROM users
    WHERE id = $1
  `, [req.user.id]);

  const user = userResult.rows[0];

  // Get billing history (mock for now)
  const billingHistory = []; // TODO: Implement Stripe integration

  // Calculate next billing date (mock)
  const nextBillingDate = new Date();
  nextBillingDate.setMonth(nextBillingDate.getMonth() + 1);

  res.json({
    tier: user.subscription_tier,
    status: user.subscription_status,
    customer_id: user.stripe_customer_id,
    member_since: user.created_at,
    next_billing_date: nextBillingDate.toISOString(),
    billing_history: billingHistory,
    available_tiers: [
      {
        name: 'free',
        price: 0,
        currency: 'USD',
        interval: 'month',
        features: SUBSCRIPTION_LIMITS.free
      },
      {
        name: 'starter',
        price: 49,
        currency: 'USD',
        interval: 'month',
        features: SUBSCRIPTION_LIMITS.starter
      },
      {
        name: 'pro',
        price: 149,
        currency: 'USD',
        interval: 'month',
        features: SUBSCRIPTION_LIMITS.pro
      },
      {
        name: 'scale',
        price: 299,
        currency: 'USD',
        interval: 'month',
        features: SUBSCRIPTION_LIMITS.scale
      }
    ]
  });
}));

// Get usage history
router.get('/usage/history', asyncHandler(async (req, res) => {
  const { months = 6 } = req.query;

  const result = await query(`
    SELECT period_start, period_end, leads_found, enrichments_performed, 
           emails_sent, api_calls
    FROM subscription_usage
    WHERE user_id = $1
    ORDER BY period_start DESC
    LIMIT $2
  `, [req.user.id, parseInt(months)]);

  res.json({
    history: result.rows.map(row => ({
      period: {
        start: row.period_start,
        end: row.period_end
      },
      usage: {
        leads_found: row.leads_found,
        enrichments_performed: row.enrichments_performed,
        emails_sent: row.emails_sent,
        api_calls: row.api_calls
      }
    }))
  });
}));

module.exports = router;
