const { query, transaction } = require('../database/connection');
const logger = require('../utils/logger');
const crypto = require('crypto');

/**
 * GDPR Compliance Service
 * Handles data retention, right to be forgotten, consent management, and audit trails
 */
class GDPRService {
  constructor() {
    this.defaultRetentionPeriod = 90; // days
    this.retentionPolicies = {
      leads: 90,           // 90 days for lead data
      audit_logs: 2555,    // 7 years for audit logs
      usage_data: 365,     // 1 year for usage analytics
      email_verifications: 30, // 30 days for email verification cache
      exports: 7           // 7 days for export files
    };
  }

  /**
   * Right to be Forgotten - Complete data erasure
   */
  async rightToBeForgotten(email, requestedBy, reason = 'user_request') {
    return transaction(async (client) => {
      try {
        // Log the erasure request
        const erasureId = crypto.randomUUID();
        
        await client.query(`
          INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
          VALUES ($1, 'gdpr_erasure', $2, 'erasure_requested', $3, $4)
        `, [
          requestedBy,
          erasureId,
          JSON.stringify({ email, reason, timestamp: new Date().toISOString() }),
          null
        ]);

        // Find all data associated with this email
        const dataLocations = await this.findPersonalData(email, client);

        // Anonymize/delete data in stages
        const erasureResults = {
          erasure_id: erasureId,
          email,
          requested_by: requestedBy,
          requested_at: new Date().toISOString(),
          data_found: dataLocations,
          actions_taken: []
        };

        // 1. Delete or anonymize leads
        if (dataLocations.leads.length > 0) {
          const result = await client.query(`
            UPDATE leads 
            SET email = 'anonymized@privacy.local',
                first_name = '[REDACTED]',
                last_name = '[REDACTED]',
                full_name = '[REDACTED]',
                phone = '[REDACTED]',
                linkedin_url = NULL,
                notes = '[DATA ERASED PER GDPR REQUEST]',
                updated_at = NOW()
            WHERE email = $1
            RETURNING id
          `, [email]);

          erasureResults.actions_taken.push({
            table: 'leads',
            action: 'anonymized',
            count: result.rowCount
          });
        }

        // 2. Delete email verifications
        if (dataLocations.email_verifications.length > 0) {
          const result = await client.query('DELETE FROM email_verifications WHERE email = $1', [email]);
          erasureResults.actions_taken.push({
            table: 'email_verifications',
            action: 'deleted',
            count: result.rowCount
          });
        }

        // 3. Delete user account if exists
        if (dataLocations.users.length > 0) {
          // First delete related data
          await client.query('DELETE FROM subscription_usage WHERE user_id = $1', [dataLocations.users[0].id]);
          await client.query('DELETE FROM lead_actions WHERE user_id = $1', [dataLocations.users[0].id]);
          await client.query('DELETE FROM search_jobs WHERE user_id = $1', [dataLocations.users[0].id]);
          await client.query('DELETE FROM exports WHERE user_id = $1', [dataLocations.users[0].id]);
          await client.query('DELETE FROM webhooks WHERE user_id = $1', [dataLocations.users[0].id]);
          await client.query('DELETE FROM integrations WHERE user_id = $1', [dataLocations.users[0].id]);
          
          // Finally delete user
          const result = await client.query('DELETE FROM users WHERE email = $1', [email]);
          erasureResults.actions_taken.push({
            table: 'users',
            action: 'deleted',
            count: result.rowCount
          });
        }

        // 4. Log completion
        await client.query(`
          INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
          VALUES ($1, 'gdpr_erasure', $2, 'erasure_completed', $3, $4)
        `, [
          requestedBy,
          erasureId,
          JSON.stringify(erasureResults),
          null
        ]);

        logger.info('GDPR erasure completed', erasureResults);
        return erasureResults;

      } catch (error) {
        logger.error('GDPR erasure failed:', error);
        throw error;
      }
    });
  }

  /**
   * Data Subject Access Request - Export all personal data
   */
  async dataSubjectAccessRequest(email, requestedBy, format = 'json') {
    try {
      const requestId = crypto.randomUUID();
      
      // Log the access request
      await query(`
        INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
        VALUES ($1, 'gdpr_access', $2, 'access_requested', $3, $4)
      `, [
        requestedBy,
        requestId,
        JSON.stringify({ email, format, timestamp: new Date().toISOString() }),
        null
      ]);

      // Collect all personal data
      const personalData = await this.collectPersonalData(email);

      const accessResponse = {
        request_id: requestId,
        email,
        requested_by: requestedBy,
        requested_at: new Date().toISOString(),
        format,
        data: personalData,
        data_sources: Object.keys(personalData),
        retention_info: this.getRetentionInfo()
      };

      // Log completion
      await query(`
        INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
        VALUES ($1, 'gdpr_access', $2, 'access_completed', $3, $4)
      `, [
        requestedBy,
        requestId,
        JSON.stringify({ request_id: requestId, data_sources: Object.keys(personalData) }),
        null
      ]);

      logger.info('GDPR access request completed', { requestId, email, dataSources: Object.keys(personalData) });
      return accessResponse;

    } catch (error) {
      logger.error('GDPR access request failed:', error);
      throw error;
    }
  }

  /**
   * Data Retention Policy Enforcement
   */
  async enforceRetentionPolicies() {
    const results = {
      enforcement_id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      tables_processed: [],
      total_deleted: 0
    };

    try {
      // Clean up leads older than retention period
      const leadsResult = await query(`
        DELETE FROM leads 
        WHERE created_at < NOW() - INTERVAL '${this.retentionPolicies.leads} days'
        RETURNING id
      `);
      
      results.tables_processed.push({
        table: 'leads',
        retention_days: this.retentionPolicies.leads,
        deleted_count: leadsResult.rowCount
      });
      results.total_deleted += leadsResult.rowCount;

      // Clean up old email verifications
      const emailVerificationsResult = await query(`
        DELETE FROM email_verifications 
        WHERE verified_at < NOW() - INTERVAL '${this.retentionPolicies.email_verifications} days'
        RETURNING email
      `);
      
      results.tables_processed.push({
        table: 'email_verifications',
        retention_days: this.retentionPolicies.email_verifications,
        deleted_count: emailVerificationsResult.rowCount
      });
      results.total_deleted += emailVerificationsResult.rowCount;

      // Clean up expired exports
      const exportsResult = await query(`
        DELETE FROM exports 
        WHERE expires_at < NOW()
        RETURNING id
      `);
      
      results.tables_processed.push({
        table: 'exports',
        retention_days: this.retentionPolicies.exports,
        deleted_count: exportsResult.rowCount
      });
      results.total_deleted += exportsResult.rowCount;

      // Clean up old connector logs (keep only recent ones)
      const connectorLogsResult = await query(`
        DELETE FROM connector_logs 
        WHERE created_at < NOW() - INTERVAL '30 days'
        RETURNING id
      `);
      
      results.tables_processed.push({
        table: 'connector_logs',
        retention_days: 30,
        deleted_count: connectorLogsResult.rowCount
      });
      results.total_deleted += connectorLogsResult.rowCount;

      // Log retention enforcement
      await query(`
        INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
        VALUES (NULL, 'data_retention', $1, 'retention_enforced', $2, NULL)
      `, [results.enforcement_id, JSON.stringify(results)]);

      logger.info('Data retention policies enforced', results);
      return results;

    } catch (error) {
      logger.error('Data retention enforcement failed:', error);
      throw error;
    }
  }

  /**
   * Consent Management
   */
  async recordConsent(email, consentType, granted, ipAddress, userAgent) {
    try {
      const consentId = crypto.randomUUID();
      
      await query(`
        INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
        VALUES (NULL, 'consent', $1, $2, $3, $4)
      `, [
        consentId,
        granted ? 'consent_granted' : 'consent_revoked',
        JSON.stringify({
          email,
          consent_type: consentType,
          granted,
          user_agent: userAgent,
          timestamp: new Date().toISOString()
        }),
        ipAddress
      ]);

      // If consent revoked for marketing, mark lead as do not contact
      if (!granted && consentType === 'marketing') {
        await query(`
          UPDATE leads 
          SET contact_status = 'do_not_contact',
              updated_at = NOW()
          WHERE email = $1
        `, [email]);
      }

      logger.info('Consent recorded', { email, consentType, granted, consentId });
      return { consent_id: consentId, recorded_at: new Date().toISOString() };

    } catch (error) {
      logger.error('Consent recording failed:', error);
      throw error;
    }
  }

  /**
   * Opt-out handling
   */
  async handleOptOut(email, optOutType = 'all', reason = 'user_request') {
    try {
      const optOutId = crypto.randomUUID();

      // Mark lead as do not contact
      const leadResult = await query(`
        UPDATE leads 
        SET contact_status = 'do_not_contact',
            notes = COALESCE(notes, '') || $1,
            updated_at = NOW()
        WHERE email = $2
        RETURNING id
      `, [
        `\n\nOPT-OUT: ${optOutType} on ${new Date().toISOString()} - Reason: ${reason}`,
        email
      ]);

      // Log opt-out
      await query(`
        INSERT INTO audit_logs (user_id, entity_type, entity_id, action, changes, ip_address)
        VALUES (NULL, 'opt_out', $1, 'opted_out', $2, NULL)
      `, [
        optOutId,
        JSON.stringify({
          email,
          opt_out_type: optOutType,
          reason,
          leads_affected: leadResult.rowCount,
          timestamp: new Date().toISOString()
        })
      ]);

      logger.info('Opt-out processed', { email, optOutType, reason, optOutId });
      
      return {
        opt_out_id: optOutId,
        email,
        type: optOutType,
        leads_affected: leadResult.rowCount,
        processed_at: new Date().toISOString()
      };

    } catch (error) {
      logger.error('Opt-out processing failed:', error);
      throw error;
    }
  }

  /**
   * Find all personal data for a given email
   */
  async findPersonalData(email, client = null) {
    const db = client || { query };
    
    const dataLocations = {
      users: [],
      leads: [],
      email_verifications: [],
      audit_logs: []
    };

    // Find in users table
    const users = await db.query('SELECT id, email, first_name, last_name FROM users WHERE email = $1', [email]);
    dataLocations.users = users.rows;

    // Find in leads table
    const leads = await db.query('SELECT id, email, full_name FROM leads WHERE email = $1', [email]);
    dataLocations.leads = leads.rows;

    // Find in email verifications
    const verifications = await db.query('SELECT email, verified_at FROM email_verifications WHERE email = $1', [email]);
    dataLocations.email_verifications = verifications.rows;

    // Find in audit logs (mentions in changes field)
    const auditLogs = await db.query(`
      SELECT id, action, created_at 
      FROM audit_logs 
      WHERE changes::text ILIKE $1
    `, [`%${email}%`]);
    dataLocations.audit_logs = auditLogs.rows;

    return dataLocations;
  }

  /**
   * Collect all personal data for access request
   */
  async collectPersonalData(email) {
    const personalData = {};

    // User account data
    const users = await query(`
      SELECT id, email, first_name, last_name, company, phone, 
             subscription_tier, created_at, last_login_at
      FROM users WHERE email = $1
    `, [email]);
    if (users.rows.length > 0) {
      personalData.account = users.rows[0];
    }

    // Lead data
    const leads = await query(`
      SELECT id, first_name, last_name, full_name, title, company, 
             email, phone, location, created_at, source_url
      FROM leads WHERE email = $1
    `, [email]);
    personalData.leads = leads.rows;

    // Usage data
    if (personalData.account) {
      const usage = await query(`
        SELECT period_start, period_end, leads_found, enrichments_performed, 
               emails_sent, api_calls, created_at
        FROM subscription_usage WHERE user_id = $1
        ORDER BY period_start DESC
      `, [personalData.account.id]);
      personalData.usage_history = usage.rows;
    }

    // Email verification data
    const verifications = await query(`
      SELECT email, syntax_valid, mx_record_valid, smtp_valid, 
             deliverability_score, verified_at
      FROM email_verifications WHERE email = $1
    `, [email]);
    personalData.email_verifications = verifications.rows;

    return personalData;
  }

  /**
   * Get retention information
   */
  getRetentionInfo() {
    return {
      retention_policies: this.retentionPolicies,
      data_categories: {
        'User Account Data': `Retained until account deletion or ${this.retentionPolicies.leads} days of inactivity`,
        'Lead Data': `Automatically deleted after ${this.retentionPolicies.leads} days`,
        'Usage Analytics': `Retained for ${this.retentionPolicies.usage_data} days`,
        'Audit Logs': `Retained for ${this.retentionPolicies.audit_logs} days for compliance`,
        'Email Verifications': `Cached for ${this.retentionPolicies.email_verifications} days`
      },
      legal_basis: {
        'Lead Generation': 'Legitimate interest (Article 6(1)(f) GDPR)',
        'Account Management': 'Contract performance (Article 6(1)(b) GDPR)',
        'Audit Logs': 'Legal obligation (Article 6(1)(c) GDPR)'
      }
    };
  }

  /**
   * Generate GDPR compliance report
   */
  async generateComplianceReport() {
    try {
      const report = {
        report_id: crypto.randomUUID(),
        generated_at: new Date().toISOString(),
        retention_status: {},
        consent_summary: {},
        data_volume: {},
        recent_requests: {}
      };

      // Check retention compliance
      for (const [table, days] of Object.entries(this.retentionPolicies)) {
        const result = await query(`
          SELECT COUNT(*) as total,
                 COUNT(CASE WHEN created_at > NOW() - INTERVAL '${days} days' THEN 1 END) as within_retention
          FROM ${table}
          WHERE created_at IS NOT NULL
        `);
        
        if (result.rows.length > 0) {
          const row = result.rows[0];
          report.retention_status[table] = {
            total_records: parseInt(row.total),
            within_retention: parseInt(row.within_retention),
            expired_records: parseInt(row.total) - parseInt(row.within_retention),
            retention_days: days
          };
        }
      }

      // Data volume summary
      const dataVolume = await Promise.all([
        query('SELECT COUNT(*) as count FROM users'),
        query('SELECT COUNT(*) as count FROM leads'),
        query('SELECT COUNT(*) as count FROM email_verifications'),
        query('SELECT COUNT(*) as count FROM audit_logs WHERE created_at > NOW() - INTERVAL \'30 days\'')
      ]);

      report.data_volume = {
        users: parseInt(dataVolume[0].rows[0].count),
        leads: parseInt(dataVolume[1].rows[0].count),
        email_verifications: parseInt(dataVolume[2].rows[0].count),
        recent_audit_logs: parseInt(dataVolume[3].rows[0].count)
      };

      // Recent GDPR requests
      const recentRequests = await query(`
        SELECT entity_type, action, COUNT(*) as count
        FROM audit_logs
        WHERE entity_type IN ('gdpr_erasure', 'gdpr_access', 'consent', 'opt_out')
        AND created_at > NOW() - INTERVAL '30 days'
        GROUP BY entity_type, action
        ORDER BY count DESC
      `);

      report.recent_requests = recentRequests.rows.reduce((acc, row) => {
        const key = `${row.entity_type}_${row.action}`;
        acc[key] = parseInt(row.count);
        return acc;
      }, {});

      logger.info('GDPR compliance report generated', { reportId: report.report_id });
      return report;

    } catch (error) {
      logger.error('GDPR compliance report generation failed:', error);
      throw error;
    }
  }
}

module.exports = new GDPRService();
