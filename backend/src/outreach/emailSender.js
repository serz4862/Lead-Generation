const sgMail = require('@sendgrid/mail');
const nodemailer = require('nodemailer');
const logger = require('../utils/logger');
const { query } = require('../database/connection');

/**
 * Email Sender
 * Handles email delivery via SendGrid and SMTP with tracking and personalization
 */
class EmailSender {
  constructor(options = {}) {
    this.options = {
      provider: options.provider || 'sendgrid', // 'sendgrid' or 'smtp'
      fromEmail: options.fromEmail || 'noreply@leadforge.ai',
      fromName: options.fromName || 'LeadForge',
      trackOpens: options.trackOpens !== false,
      trackClicks: options.trackClicks !== false,
      ...options
    };

    this.setupProvider();
  }

  setupProvider() {
    if (this.options.provider === 'sendgrid') {
      if (process.env.SENDGRID_API_KEY) {
        sgMail.setApiKey(process.env.SENDGRID_API_KEY);
        logger.info('SendGrid email provider initialized');
      } else {
        logger.warn('SendGrid API key not found, email sending will fail');
      }
    } else if (this.options.provider === 'smtp') {
      this.transporter = nodemailer.createTransporter({
        host: process.env.SMTP_HOST || 'smtp.gmail.com',
        port: process.env.SMTP_PORT || 587,
        secure: false,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASSWORD
        }
      });
      logger.info('SMTP email provider initialized');
    }
  }

  async sendEmail(emailData) {
    const {
      to,
      subject,
      body,
      actionId,
      leadId,
      userId,
      templateId,
      personalization = {}
    } = emailData;

    try {
      // Apply personalization
      const personalizedSubject = this.applyPersonalization(subject, personalization);
      const personalizedBody = this.applyPersonalization(body, personalization);

      // Prepare email
      const email = {
        to,
        from: {
          email: this.options.fromEmail,
          name: this.options.fromName
        },
        subject: personalizedSubject,
        html: this.wrapEmailContent(personalizedBody, actionId),
        text: this.htmlToText(personalizedBody)
      };

      // Add tracking
      if (this.options.trackOpens || this.options.trackClicks) {
        email.tracking_settings = {
          click_tracking: { enable: this.options.trackClicks },
          open_tracking: { enable: this.options.trackOpens }
        };
      }

      // Send email
      let result;
      if (this.options.provider === 'sendgrid') {
        result = await this.sendViaSendGrid(email);
      } else {
        result = await this.sendViaSmtp(email);
      }

      // Update action status
      if (actionId) {
        await this.updateActionStatus(actionId, 'completed', result.messageId);
      }

      logger.info('Email sent successfully', {
        to,
        subject: personalizedSubject,
        messageId: result.messageId,
        actionId
      });

      return {
        success: true,
        messageId: result.messageId,
        to,
        subject: personalizedSubject
      };
    } catch (error) {
      // Update action status
      if (actionId) {
        await this.updateActionStatus(actionId, 'failed', null, error.message);
      }

      logger.error('Email sending failed', {
        to,
        subject,
        error: error.message,
        actionId
      });

      throw error;
    }
  }

  async sendViaSendGrid(email) {
    const response = await sgMail.send(email);
    return {
      messageId: response[0].headers['x-message-id'] || 'sendgrid_' + Date.now(),
      provider: 'sendgrid'
    };
  }

  async sendViaSmtp(email) {
    const info = await this.transporter.sendMail(email);
    return {
      messageId: info.messageId,
      provider: 'smtp'
    };
  }

  applyPersonalization(text, personalization) {
    let result = text;
    
    // Default tokens
    const defaultTokens = {
      first_name: 'there',
      company: 'your company',
      sender_name: this.options.fromName
    };

    const tokens = { ...defaultTokens, ...personalization };
    
    // Replace tokens
    Object.entries(tokens).forEach(([token, value]) => {
      const regex = new RegExp(`{${token}}`, 'gi');
      result = result.replace(regex, value || '');
    });
    
    return result;
  }

  wrapEmailContent(body, actionId) {
    const trackingPixel = actionId ? 
      `<img src="${process.env.API_BASE_URL}/track/open/${actionId}" width="1" height="1" alt="" />` : 
      '';

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Email</title>
      </head>
      <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
        <div style="max-width: 600px; margin: 0 auto; padding: 20px;">
          ${body}
          
          <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #eee; font-size: 12px; color: #666;">
            <p>This email was sent by LeadForge. If you'd like to unsubscribe, 
            <a href="${process.env.API_BASE_URL}/unsubscribe/${actionId}">click here</a>.</p>
          </div>
          ${trackingPixel}
        </div>
      </body>
      </html>
    `;
  }

  htmlToText(html) {
    // Simple HTML to text conversion
    return html
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim();
  }

  async updateActionStatus(actionId, status, messageId = null, error = null) {
    try {
      const updates = { status };
      const values = [actionId];
      let paramIndex = 2;

      let updateQuery = 'UPDATE lead_actions SET status = $1, updated_at = NOW()';

      if (status === 'completed' && messageId) {
        updateQuery += `, sent_at = NOW(), external_id = $${paramIndex}`;
        values.push(messageId);
        paramIndex++;
      }

      if (error) {
        updateQuery += `, external_data = $${paramIndex}`;
        values.push(JSON.stringify({ error }));
        paramIndex++;
      }

      updateQuery += ' WHERE id = $' + (paramIndex);
      values.push(actionId);

      await query(updateQuery, values);
    } catch (dbError) {
      logger.error('Failed to update action status:', dbError);
    }
  }

  // Batch email sending
  async sendBatchEmails(emails, options = {}) {
    const batchSize = options.batchSize || 10;
    const delay = options.delay || 1000; // 1 second between batches
    const results = [];

    for (let i = 0; i < emails.length; i += batchSize) {
      const batch = emails.slice(i, i + batchSize);
      
      const batchPromises = batch.map(email => 
        this.sendEmail(email).catch(error => ({
          success: false,
          error: error.message,
          to: email.to
        }))
      );

      const batchResults = await Promise.all(batchPromises);
      results.push(...batchResults);

      // Delay between batches
      if (i + batchSize < emails.length) {
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }

    return results;
  }

  // Get email templates
  async getTemplate(templateId) {
    try {
      const result = await query(
        'SELECT * FROM email_templates WHERE id = $1',
        [templateId]
      );
      
      return result.rows[0] || null;
    } catch (error) {
      logger.error('Failed to get email template:', error);
      return null;
    }
  }

  // Send templated email
  async sendTemplatedEmail(templateId, to, personalization, actionId) {
    const template = await this.getTemplate(templateId);
    
    if (!template) {
      throw new Error(`Template not found: ${templateId}`);
    }

    return await this.sendEmail({
      to,
      subject: template.subject,
      body: template.body,
      actionId,
      personalization
    });
  }
}

module.exports = EmailSender;
