const express = require('express');
const { body, validationResult } = require('express-validator');
const { asyncHandler, ValidationError } = require('../middleware/errorHandler');
const stripeService = require('../billing/stripeService');
const logger = require('../utils/logger');

const router = express.Router();

// Get subscription plans
router.get('/plans', asyncHandler(async (req, res) => {
  const plans = stripeService.getSubscriptionPlans();
  
  res.json({
    plans: Object.entries(plans).map(([tier, plan]) => ({
      tier,
      name: tier.charAt(0).toUpperCase() + tier.slice(1),
      price: plan.amount / 100, // Convert cents to dollars
      interval: plan.interval,
      features: plan.features,
      priceId: plan.priceId
    }))
  });
}));

// Create subscription
router.post('/subscribe', [
  body('priceId').notEmpty(),
  body('paymentMethodId').notEmpty()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { priceId, paymentMethodId } = req.body;

  try {
    const subscription = await stripeService.createSubscription(
      req.user.id,
      priceId,
      paymentMethodId
    );

    res.json({
      message: 'Subscription created successfully',
      subscription
    });
  } catch (error) {
    logger.error('Subscription creation failed:', error);
    res.status(400).json({
      error: 'subscription_failed',
      message: error.message
    });
  }
}));

// Upgrade subscription
router.post('/upgrade', [
  body('priceId').notEmpty()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { priceId } = req.body;

  try {
    const subscription = await stripeService.upgradeSubscription(req.user.id, priceId);

    res.json({
      message: 'Subscription upgraded successfully',
      subscription: {
        id: subscription.id,
        status: subscription.status
      }
    });
  } catch (error) {
    logger.error('Subscription upgrade failed:', error);
    res.status(400).json({
      error: 'upgrade_failed',
      message: error.message
    });
  }
}));

// Cancel subscription
router.post('/cancel', asyncHandler(async (req, res) => {
  try {
    const subscription = await stripeService.cancelSubscription(req.user.id);

    res.json({
      message: 'Subscription cancelled successfully',
      subscription: {
        id: subscription.id,
        cancel_at_period_end: subscription.cancel_at_period_end,
        current_period_end: subscription.current_period_end
      }
    });
  } catch (error) {
    logger.error('Subscription cancellation failed:', error);
    res.status(400).json({
      error: 'cancellation_failed',
      message: error.message
    });
  }
}));

// Get customer portal URL
router.post('/portal', [
  body('returnUrl').isURL()
], asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw new ValidationError('Validation failed', errors.array());
  }

  const { returnUrl } = req.body;

  try {
    const portalUrl = await stripeService.getCustomerPortalUrl(req.user.id, returnUrl);

    res.json({
      portal_url: portalUrl
    });
  } catch (error) {
    logger.error('Customer portal creation failed:', error);
    res.status(400).json({
      error: 'portal_failed',
      message: error.message
    });
  }
}));

// Get usage and billing information
router.get('/usage', asyncHandler(async (req, res) => {
  try {
    const usageBilling = await stripeService.getUsageBasedBilling(req.user.id);

    res.json(usageBilling);
  } catch (error) {
    logger.error('Failed to get usage billing:', error);
    res.status(500).json({
      error: 'billing_error',
      message: 'Failed to retrieve billing information'
    });
  }
}));

// Stripe webhook endpoint (public - no auth required)
router.post('/webhook', express.raw({ type: 'application/json' }), asyncHandler(async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event;

  try {
    const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    logger.error('Webhook signature verification failed:', err);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    await stripeService.handleWebhook(event);
    res.json({ received: true });
  } catch (error) {
    logger.error('Webhook processing failed:', error);
    res.status(500).json({
      error: 'webhook_processing_failed',
      message: error.message
    });
  }
}));

module.exports = router;
