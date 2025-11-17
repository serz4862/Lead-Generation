const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { query } = require('../database/connection');
const logger = require('../utils/logger');

/**
 * Stripe Billing Service
 * Handles subscription management, payments, and tier upgrades
 */
class StripeService {
  constructor() {
    this.subscriptionPlans = {
      free: {
        priceId: null,
        amount: 0,
        interval: 'month',
        features: {
          max_leads_per_month: 50,
          max_enrichments_per_month: 50,
          max_emails_per_day: 10,
          max_api_calls_per_minute: 10
        }
      },
      starter: {
        priceId: process.env.STRIPE_STARTER_PRICE_ID || 'price_starter_test',
        amount: 4900, // $49.00
        interval: 'month',
        features: {
          max_leads_per_month: 1000,
          max_enrichments_per_month: 1000,
          max_emails_per_day: 100,
          max_api_calls_per_minute: 100
        }
      },
      pro: {
        priceId: process.env.STRIPE_PRO_PRICE_ID || 'price_pro_test',
        amount: 14900, // $149.00
        interval: 'month',
        features: {
          max_leads_per_month: 10000,
          max_enrichments_per_month: 10000,
          max_emails_per_day: 500,
          max_api_calls_per_minute: 500
        }
      },
      scale: {
        priceId: process.env.STRIPE_SCALE_PRICE_ID || 'price_scale_test',
        amount: 29900, // $299.00
        interval: 'month',
        features: {
          max_leads_per_month: 50000,
          max_enrichments_per_month: 50000,
          max_emails_per_day: 2000,
          max_api_calls_per_minute: 1000
        }
      }
    };
  }

  async createCustomer(user) {
    try {
      const customer = await stripe.customers.create({
        email: user.email,
        name: `${user.first_name} ${user.last_name}`,
        metadata: {
          userId: user.id,
          company: user.company || ''
        }
      });

      // Update user with Stripe customer ID
      await query(
        'UPDATE users SET stripe_customer_id = $1 WHERE id = $2',
        [customer.id, user.id]
      );

      logger.info('Stripe customer created', { userId: user.id, customerId: customer.id });
      return customer;
    } catch (error) {
      logger.error('Failed to create Stripe customer:', error);
      throw error;
    }
  }

  async createSubscription(userId, priceId, paymentMethodId) {
    try {
      // Get user and ensure they have a Stripe customer ID
      const userResult = await query('SELECT * FROM users WHERE id = $1', [userId]);
      const user = userResult.rows[0];

      if (!user) {
        throw new Error('User not found');
      }

      let customerId = user.stripe_customer_id;
      if (!customerId) {
        const customer = await this.createCustomer(user);
        customerId = customer.id;
      }

      // Attach payment method to customer
      await stripe.paymentMethods.attach(paymentMethodId, {
        customer: customerId,
      });

      // Set as default payment method
      await stripe.customers.update(customerId, {
        invoice_settings: {
          default_payment_method: paymentMethodId,
        },
      });

      // Create subscription
      const subscription = await stripe.subscriptions.create({
        customer: customerId,
        items: [{ price: priceId }],
        payment_behavior: 'default_incomplete',
        payment_settings: { save_default_payment_method: 'on_subscription' },
        expand: ['latest_invoice.payment_intent'],
      });

      // Determine tier from price ID
      const tier = this.getTierFromPriceId(priceId);

      // Update user subscription
      await query(`
        UPDATE users 
        SET subscription_tier = $1, subscription_status = $2, updated_at = NOW()
        WHERE id = $3
      `, [tier, subscription.status, userId]);

      logger.info('Subscription created', { 
        userId, 
        subscriptionId: subscription.id, 
        tier,
        status: subscription.status 
      });

      return {
        subscriptionId: subscription.id,
        clientSecret: subscription.latest_invoice.payment_intent.client_secret,
        status: subscription.status
      };
    } catch (error) {
      logger.error('Failed to create subscription:', error);
      throw error;
    }
  }

  async cancelSubscription(userId) {
    try {
      const userResult = await query('SELECT stripe_customer_id FROM users WHERE id = $1', [userId]);
      const user = userResult.rows[0];

      if (!user?.stripe_customer_id) {
        throw new Error('No Stripe customer found');
      }

      // Get active subscriptions
      const subscriptions = await stripe.subscriptions.list({
        customer: user.stripe_customer_id,
        status: 'active',
      });

      if (subscriptions.data.length === 0) {
        throw new Error('No active subscription found');
      }

      // Cancel the subscription at period end
      const canceledSubscription = await stripe.subscriptions.update(
        subscriptions.data[0].id,
        { cancel_at_period_end: true }
      );

      // Update user status
      await query(`
        UPDATE users 
        SET subscription_status = 'cancelled', updated_at = NOW()
        WHERE id = $1
      `, [userId]);

      logger.info('Subscription cancelled', { userId, subscriptionId: canceledSubscription.id });

      return canceledSubscription;
    } catch (error) {
      logger.error('Failed to cancel subscription:', error);
      throw error;
    }
  }

  async upgradeSubscription(userId, newPriceId) {
    try {
      const userResult = await query('SELECT stripe_customer_id FROM users WHERE id = $1', [userId]);
      const user = userResult.rows[0];

      if (!user?.stripe_customer_id) {
        throw new Error('No Stripe customer found');
      }

      // Get current subscription
      const subscriptions = await stripe.subscriptions.list({
        customer: user.stripe_customer_id,
        status: 'active',
      });

      if (subscriptions.data.length === 0) {
        throw new Error('No active subscription found');
      }

      const subscription = subscriptions.data[0];

      // Update subscription
      const updatedSubscription = await stripe.subscriptions.update(subscription.id, {
        items: [{
          id: subscription.items.data[0].id,
          price: newPriceId,
        }],
        proration_behavior: 'create_prorations',
      });

      // Determine new tier
      const newTier = this.getTierFromPriceId(newPriceId);

      // Update user subscription tier
      await query(`
        UPDATE users 
        SET subscription_tier = $1, updated_at = NOW()
        WHERE id = $2
      `, [newTier, userId]);

      logger.info('Subscription upgraded', { 
        userId, 
        subscriptionId: updatedSubscription.id, 
        newTier 
      });

      return updatedSubscription;
    } catch (error) {
      logger.error('Failed to upgrade subscription:', error);
      throw error;
    }
  }

  async handleWebhook(event) {
    try {
      switch (event.type) {
        case 'customer.subscription.created':
        case 'customer.subscription.updated':
          await this.handleSubscriptionUpdate(event.data.object);
          break;

        case 'customer.subscription.deleted':
          await this.handleSubscriptionCanceled(event.data.object);
          break;

        case 'invoice.payment_succeeded':
          await this.handlePaymentSucceeded(event.data.object);
          break;

        case 'invoice.payment_failed':
          await this.handlePaymentFailed(event.data.object);
          break;

        default:
          logger.info(`Unhandled webhook event type: ${event.type}`);
      }
    } catch (error) {
      logger.error('Webhook handling failed:', error);
      throw error;
    }
  }

  async handleSubscriptionUpdate(subscription) {
    try {
      // Find user by customer ID
      const userResult = await query(
        'SELECT id FROM users WHERE stripe_customer_id = $1',
        [subscription.customer]
      );

      if (userResult.rows.length === 0) {
        logger.warn('User not found for subscription update', { customerId: subscription.customer });
        return;
      }

      const userId = userResult.rows[0].id;
      const tier = this.getTierFromSubscription(subscription);

      // Update user subscription
      await query(`
        UPDATE users 
        SET subscription_tier = $1, subscription_status = $2, updated_at = NOW()
        WHERE id = $3
      `, [tier, subscription.status, userId]);

      logger.info('Subscription updated via webhook', { userId, tier, status: subscription.status });
    } catch (error) {
      logger.error('Failed to handle subscription update:', error);
      throw error;
    }
  }

  async handleSubscriptionCanceled(subscription) {
    try {
      const userResult = await query(
        'SELECT id FROM users WHERE stripe_customer_id = $1',
        [subscription.customer]
      );

      if (userResult.rows.length === 0) {
        return;
      }

      const userId = userResult.rows[0].id;

      // Downgrade to free tier
      await query(`
        UPDATE users 
        SET subscription_tier = 'free', subscription_status = 'cancelled', updated_at = NOW()
        WHERE id = $1
      `, [userId]);

      logger.info('Subscription cancelled via webhook', { userId });
    } catch (error) {
      logger.error('Failed to handle subscription cancellation:', error);
      throw error;
    }
  }

  async handlePaymentSucceeded(invoice) {
    try {
      const userResult = await query(
        'SELECT id FROM users WHERE stripe_customer_id = $1',
        [invoice.customer]
      );

      if (userResult.rows.length === 0) {
        return;
      }

      const userId = userResult.rows[0].id;

      // Update subscription status to active
      await query(`
        UPDATE users 
        SET subscription_status = 'active', updated_at = NOW()
        WHERE id = $1
      `, [userId]);

      logger.info('Payment succeeded via webhook', { userId, invoiceId: invoice.id });
    } catch (error) {
      logger.error('Failed to handle payment success:', error);
      throw error;
    }
  }

  async handlePaymentFailed(invoice) {
    try {
      const userResult = await query(
        'SELECT id FROM users WHERE stripe_customer_id = $1',
        [invoice.customer]
      );

      if (userResult.rows.length === 0) {
        return;
      }

      const userId = userResult.rows[0].id;

      // Update subscription status
      await query(`
        UPDATE users 
        SET subscription_status = 'past_due', updated_at = NOW()
        WHERE id = $1
      `, [userId]);

      logger.warn('Payment failed via webhook', { userId, invoiceId: invoice.id });
    } catch (error) {
      logger.error('Failed to handle payment failure:', error);
      throw error;
    }
  }

  getTierFromPriceId(priceId) {
    for (const [tier, plan] of Object.entries(this.subscriptionPlans)) {
      if (plan.priceId === priceId) {
        return tier;
      }
    }
    return 'free';
  }

  getTierFromSubscription(subscription) {
    if (subscription.items?.data?.[0]?.price?.id) {
      return this.getTierFromPriceId(subscription.items.data[0].price.id);
    }
    return 'free';
  }

  async getCustomerPortalUrl(userId, returnUrl) {
    try {
      const userResult = await query('SELECT stripe_customer_id FROM users WHERE id = $1', [userId]);
      const user = userResult.rows[0];

      if (!user?.stripe_customer_id) {
        throw new Error('No Stripe customer found');
      }

      const session = await stripe.billingPortal.sessions.create({
        customer: user.stripe_customer_id,
        return_url: returnUrl,
      });

      return session.url;
    } catch (error) {
      logger.error('Failed to create customer portal URL:', error);
      throw error;
    }
  }

  getSubscriptionPlans() {
    return this.subscriptionPlans;
  }

  async getUsageBasedBilling(userId) {
    try {
      // Get current usage
      const now = new Date();
      const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
      
      const usageResult = await query(`
        SELECT * FROM subscription_usage
        WHERE user_id = $1 AND period_start = $2
      `, [userId, periodStart]);

      const usage = usageResult.rows[0] || {
        leads_found: 0,
        enrichments_performed: 0,
        emails_sent: 0,
        api_calls: 0
      };

      // Calculate overage charges (for scale tier)
      const user = await query('SELECT subscription_tier FROM users WHERE id = $1', [userId]);
      const tier = user.rows[0]?.subscription_tier || 'free';
      
      let overageCharges = 0;
      if (tier === 'scale') {
        const plan = this.subscriptionPlans[tier];
        
        // Calculate overage for leads
        const leadsOverage = Math.max(0, usage.leads_found - plan.features.max_leads_per_month);
        overageCharges += leadsOverage * 0.01; // $0.01 per extra lead
        
        // Calculate overage for enrichments
        const enrichmentOverage = Math.max(0, usage.enrichments_performed - plan.features.max_enrichments_per_month);
        overageCharges += enrichmentOverage * 0.005; // $0.005 per extra enrichment
      }

      return {
        usage,
        overage_charges: overageCharges,
        billing_period: {
          start: periodStart.toISOString(),
          end: new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString()
        }
      };
    } catch (error) {
      logger.error('Failed to get usage-based billing:', error);
      throw error;
    }
  }
}

module.exports = new StripeService();
