const { leadSearchQueue, enrichmentQueue, verificationQueue, outreachQueue, exportQueue } = require('../queue/jobs');
const { query } = require('../database/connection');
const logger = require('../utils/logger');
const { incrementLeadsFound, incrementEnrichments, incrementEmailsSent } = require('../monitoring/metrics');

// Initialize job processors
function initializeProcessors() {
  if (!leadSearchQueue() || !enrichmentQueue() || !verificationQueue() || !outreachQueue() || !exportQueue()) {
    logger.error('Job queues not initialized, cannot start processors');
    return;
  }

  // Lead search processor
  leadSearchQueue().process('*', 2, async (job) => {
    return await processLeadSearch(job);
  });

  // Enrichment processor
  enrichmentQueue().process('*', 5, async (job) => {
    return await processEnrichment(job);
  });

  // Email verification processor
  verificationQueue().process('*', 10, async (job) => {
    return await processVerification(job);
  });

  // Outreach processor
  outreachQueue().process('*', 3, async (job) => {
    return await processOutreach(job);
  });

  // Export processor
  exportQueue().process('*', 1, async (job) => {
    return await processExport(job);
  });

  logger.info('Job processors initialized');
}

// Lead search job processor
async function processLeadSearch(job) {
  const { jobId, userId, searchCriteria } = job.data;
  
  try {
    // Update job status to running
    await query(
      'UPDATE search_jobs SET status = $1, started_at = NOW() WHERE id = $2',
      ['running', jobId]
    );

    job.progress(10);

    // Mock lead search logic - in real implementation, this would:
    // 1. Search Google/LinkedIn based on criteria
    // 2. Scrape company websites
    // 3. Parse and extract lead information
    // 4. Apply filters and validation

    const mockLeads = await generateMockLeads(searchCriteria, userId, jobId);
    
    job.progress(50);

    // Save leads to database
    let savedCount = 0;
    for (const lead of mockLeads) {
      try {
        await query(`
          INSERT INTO leads (id, user_id, search_job_id, first_name, last_name, full_name, 
                           title, company, company_domain, email, confidence_score, 
                           source_url, crawl_timestamp, provenance, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())
        `, [
          lead.id, userId, jobId, lead.first_name, lead.last_name, lead.full_name,
          lead.title, lead.company, lead.company_domain, lead.email, lead.confidence_score,
          lead.source_url, lead.crawl_timestamp, JSON.stringify(lead.provenance)
        ]);
        
        savedCount++;
        incrementLeadsFound(userId, 'search');
      } catch (error) {
        logger.error('Error saving lead:', error);
      }
    }

    job.progress(90);

    // Update job completion
    await query(`
      UPDATE search_jobs 
      SET status = 'completed', progress = 1, results_count = $1, completed_at = NOW()
      WHERE id = $2
    `, [savedCount, jobId]);

    job.progress(100);

    logger.job('lead-search', jobId, 'completed', { leadsFound: savedCount });

    return { leadsFound: savedCount, message: 'Lead search completed successfully' };
  } catch (error) {
    // Update job as failed
    await query(`
      UPDATE search_jobs 
      SET status = 'failed', error_count = error_count + 1,
          errors = $1, completed_at = NOW()
      WHERE id = $2
    `, [JSON.stringify([{ message: error.message, timestamp: new Date() }]), jobId]);

    logger.error('Lead search job failed:', error);
    throw error;
  }
}

// Enrichment job processor
async function processEnrichment(job) {
  const { leadId, userId, provider } = job.data;
  
  try {
    // Mock enrichment logic - in real implementation:
    // 1. Call Clearbit/Hunter APIs
    // 2. Get additional lead/company data
    // 3. Update lead record with enriched data

    // Get lead
    const leadResult = await query(
      'SELECT * FROM leads WHERE id = $1 AND user_id = $2',
      [leadId, userId]
    );

    if (leadResult.rows.length === 0) {
      throw new Error('Lead not found');
    }

    const lead = leadResult.rows[0];

    // Mock enrichment data
    const enrichedData = {
      phone: '+1-555-0123',
      linkedin_url: `https://linkedin.com/in/${lead.first_name?.toLowerCase()}-${lead.last_name?.toLowerCase()}`,
      company_size: Math.floor(Math.random() * 1000) + 10,
      industry: 'Technology'
    };

    // Update lead with enriched data
    await query(`
      UPDATE leads 
      SET phone = $1, linkedin_url = $2, company_size = $3, industry = $4, updated_at = NOW()
      WHERE id = $5 AND user_id = $6
    `, [
      enrichedData.phone, enrichedData.linkedin_url, 
      enrichedData.company_size, enrichedData.industry,
      leadId, userId
    ]);

    incrementEnrichments(userId, provider);

    logger.job('enrichment', job.id, 'completed', { leadId, provider });

    return { enrichedFields: Object.keys(enrichedData) };
  } catch (error) {
    logger.error('Enrichment job failed:', error);
    throw error;
  }
}

// Email verification processor
async function processVerification(job) {
  const { email, leadId } = job.data;
  
  try {
    // Mock email verification - in real implementation:
    // 1. Check email syntax
    // 2. Verify MX records
    // 3. SMTP validation
    // 4. Deliverability scoring

    const mockVerification = {
      syntax_valid: true,
      mx_record_valid: true,
      smtp_valid: Math.random() > 0.1, // 90% valid rate
      deliverability_score: Math.random() * 0.3 + 0.7, // 0.7-1.0
      risk_level: 'low',
      disposable: false,
      catch_all: false
    };

    // Save verification result
    await query(`
      INSERT INTO email_verifications (email, syntax_valid, mx_record_valid, smtp_valid, 
                                     deliverability_score, risk_level, disposable, catch_all)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (email) DO UPDATE SET
        syntax_valid = EXCLUDED.syntax_valid,
        mx_record_valid = EXCLUDED.mx_record_valid,
        smtp_valid = EXCLUDED.smtp_valid,
        deliverability_score = EXCLUDED.deliverability_score,
        verified_at = NOW()
    `, [
      email, mockVerification.syntax_valid, mockVerification.mx_record_valid,
      mockVerification.smtp_valid, mockVerification.deliverability_score,
      mockVerification.risk_level, mockVerification.disposable, mockVerification.catch_all
    ]);

    // Update lead email confidence
    if (leadId) {
      await query(
        'UPDATE leads SET email_confidence = $1 WHERE id = $2',
        [mockVerification.deliverability_score, leadId]
      );
    }

    logger.job('verification', job.id, 'completed', { email, valid: mockVerification.smtp_valid });

    return mockVerification;
  } catch (error) {
    logger.error('Email verification failed:', error);
    throw error;
  }
}

// Outreach processor
async function processOutreach(job) {
  const { actionId, type, leadId, userId } = job.data;
  
  try {
    switch (type) {
      case 'send-email':
        return await processSendEmail(job.data);
      case 'sequence-step':
        return await processSequenceStep(job.data);
      case 'book-meeting':
        return await processBookMeeting(job.data);
      default:
        throw new Error(`Unknown outreach type: ${type}`);
    }
  } catch (error) {
    // Update action status
    await query(
      'UPDATE lead_actions SET status = $1 WHERE id = $2',
      ['failed', actionId]
    );

    logger.error('Outreach job failed:', error);
    throw error;
  }
}

async function processSendEmail(data) {
  const { actionId, subject, body, recipientEmail, userId } = data;
  
  // Mock email sending - in real implementation:
  // 1. Use SendGrid/Postmark API
  // 2. Apply email templates
  // 3. Track delivery, opens, clicks

  const mockDelivery = {
    delivered: Math.random() > 0.05, // 95% delivery rate
    messageId: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  };

  const status = mockDelivery.delivered ? 'completed' : 'failed';
  const deliveryStatus = mockDelivery.delivered ? 'delivered' : 'bounced';

  // Update action
  await query(`
    UPDATE lead_actions 
    SET status = $1, delivery_status = $2, sent_at = NOW(), external_id = $3
    WHERE id = $4
  `, [status, deliveryStatus, mockDelivery.messageId, actionId]);

  incrementEmailsSent(userId, status);

  return { delivered: mockDelivery.delivered, messageId: mockDelivery.messageId };
}

async function processSequenceStep(data) {
  const { actionId, step, leadId, userId } = data;
  
  // Process sequence step based on channel
  switch (step.channel) {
    case 'email':
      return await processSendEmail({
        ...data,
        subject: step.template.subject,
        body: step.template.body
      });
    default:
      throw new Error(`Sequence channel ${step.channel} not implemented`);
  }
}

async function processBookMeeting(data) {
  const { actionId, meetingDetails } = data;
  
  // Mock meeting booking - in real implementation:
  // 1. Integrate with calendar APIs
  // 2. Send calendar invites
  // 3. Handle scheduling conflicts

  await query(
    'UPDATE lead_actions SET status = $1 WHERE id = $2',
    ['completed', actionId]
  );

  return { meetingBooked: true, calendarEventId: 'cal_' + Date.now() };
}

// Export processor
async function processExport(job) {
  const { exportId, userId, filters, format, fields } = job.data;
  
  try {
    // Update export status
    await query(
      'UPDATE exports SET status = $1 WHERE id = $2',
      ['processing', exportId]
    );

    // Get leads data - simplified query
    const leadResult = await query(`
      SELECT * FROM leads WHERE user_id = $1
      ORDER BY created_at DESC
    `, [userId]);

    // Mock file generation - in real implementation:
    // 1. Generate CSV/Excel file
    // 2. Upload to S3
    // 3. Create presigned URL

    const mockFileUrl = `https://exports.leadforge.ai/${exportId}.${format}`;
    
    // Update export completion
    await query(`
      UPDATE exports 
      SET status = 'completed', file_url = $1, completed_at = NOW()
      WHERE id = $2
    `, [mockFileUrl, exportId]);

    logger.job('export', job.id, 'completed', { exportId, format, recordCount: leadResult.rows.length });

    return { fileUrl: mockFileUrl, recordCount: leadResult.rows.length };
  } catch (error) {
    await query(
      'UPDATE exports SET status = $1 WHERE id = $2',
      ['failed', exportId]
    );

    logger.error('Export job failed:', error);
    throw error;
  }
}

// Helper function to generate mock leads
async function generateMockLeads(criteria, userId, jobId) {
  const leads = [];
  const maxResults = Math.min(criteria.max_results || 100, 50); // Limit for demo

  const firstNames = ['John', 'Jane', 'Michael', 'Sarah', 'David', 'Lisa', 'Robert', 'Emily'];
  const lastNames = ['Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis'];
  const companies = ['Acme Corp', 'Tech Solutions', 'Global Systems', 'Innovation Labs', 'Digital Dynamics'];
  const titles = ['CEO', 'CTO', 'VP Engineering', 'Head of Product', 'Marketing Director'];

  for (let i = 0; i < maxResults; i++) {
    const firstName = firstNames[Math.floor(Math.random() * firstNames.length)];
    const lastName = lastNames[Math.floor(Math.random() * lastNames.length)];
    const company = companies[Math.floor(Math.random() * companies.length)];
    const title = titles[Math.floor(Math.random() * titles.length)];

    leads.push({
      id: `lead_${Date.now()}_${i}`,
      first_name: firstName,
      last_name: lastName,
      full_name: `${firstName} ${lastName}`,
      title,
      company,
      company_domain: company.toLowerCase().replace(/\s+/g, '') + '.com',
      email: `${firstName.toLowerCase()}.${lastName.toLowerCase()}@${company.toLowerCase().replace(/\s+/g, '')}.com`,
      confidence_score: Math.random() * 0.4 + 0.6, // 0.6-1.0
      source_url: 'https://example.com/team',
      crawl_timestamp: new Date().toISOString(),
      provenance: {
        connectors: ['google_search'],
        connector_logs: [{
          name: 'google_search',
          timestamp: new Date().toISOString(),
          success: true
        }]
      }
    });
  }

  return leads;
}

// Initialize processors when module is loaded
initializeProcessors();

module.exports = {
  initializeProcessors,
  processLeadSearch,
  processEnrichment,
  processVerification,
  processOutreach,
  processExport
};
