const dns = require('dns');
const net = require('net');
const { promisify } = require('util');
const validator = require('validator');
const logger = require('../utils/logger');
const { query } = require('../database/connection');

// Promisify DNS functions
const resolveMx = promisify(dns.resolveMx);
const resolveA = promisify(dns.resolve4);

/**
 * Email Verifier
 * Comprehensive email validation including syntax, MX records, SMTP probing, and deliverability scoring
 */
class EmailVerifier {
  constructor(options = {}) {
    this.options = {
      timeout: options.timeout || 10000,
      maxRetries: options.maxRetries || 3,
      cacheExpiry: options.cacheExpiry || 24 * 60 * 60 * 1000, // 24 hours
      smtpTimeout: options.smtpTimeout || 5000,
      fromEmail: options.fromEmail || 'verify@leadforge.ai',
      ...options
    };

    this.disposableDomains = new Set([
      '10minutemail.com', 'mailinator.com', 'guerrillamail.com',
      'tempmail.org', 'throwaway.email', 'maildrop.cc',
      'temp-mail.org', 'emailondeck.com', 'getnada.com',
      'sharklasers.com', 'yopmail.com', 'mailnesia.com'
    ]);

    this.webmailProviders = new Set([
      'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com',
      'aol.com', 'icloud.com', 'live.com', 'msn.com',
      'yahoo.co.uk', 'yahoo.ca', 'mail.com', 'zoho.com'
    ]);

    this.freeProviders = new Set([
      ...this.webmailProviders,
      'protonmail.com', 'tutanota.com', 'yandex.com',
      'mail.ru', 'gmx.com', 'rediffmail.com'
    ]);
  }

  async verifyEmail(email, options = {}) {
    const startTime = Date.now();
    
    try {
      // Check cache first
      const cached = await this.getCachedResult(email);
      if (cached && !options.skipCache) {
        logger.info('Email verification result from cache', { email, result: cached.result });
        return cached;
      }

      logger.info('Starting email verification', { email });

      const result = {
        email: email.toLowerCase(),
        timestamp: new Date().toISOString(),
        checks: {}
      };

      // Step 1: Syntax validation
      const syntaxResult = this.validateSyntax(email);
      result.checks.syntax = syntaxResult;

      if (!syntaxResult.valid) {
        result.result = 'invalid';
        result.score = 0;
        result.reason = 'Invalid email syntax';
        await this.cacheResult(result);
        return result;
      }

      const [localPart, domain] = email.toLowerCase().split('@');
      result.local_part = localPart;
      result.domain = domain;

      // Step 2: Domain analysis
      const domainResult = this.analyzeDomain(domain);
      result.checks.domain = domainResult;

      // Step 3: MX record validation
      const mxResult = await this.validateMxRecords(domain);
      result.checks.mx = mxResult;

      if (!mxResult.valid) {
        result.result = 'invalid';
        result.score = 0;
        result.reason = 'No valid MX records found';
        await this.cacheResult(result);
        return result;
      }

      // Step 4: SMTP validation (if enabled)
      let smtpResult = { valid: false, attempted: false };
      if (!options.skipSmtp) {
        smtpResult = await this.validateSmtp(email, mxResult.records[0]);
        result.checks.smtp = smtpResult;
      }

      // Step 5: Calculate final score and result
      const finalResult = this.calculateFinalResult(result);
      Object.assign(result, finalResult);

      // Step 6: Cache result
      await this.cacheResult(result);

      const duration = Date.now() - startTime;
      logger.info('Email verification completed', {
        email,
        result: result.result,
        score: result.score,
        duration: `${duration}ms`
      });

      return result;
    } catch (error) {
      logger.error('Email verification failed', { email, error: error.message });
      
      return {
        email: email.toLowerCase(),
        result: 'unknown',
        score: 0.5,
        reason: `Verification failed: ${error.message}`,
        error: true,
        timestamp: new Date().toISOString()
      };
    }
  }

  validateSyntax(email) {
    const result = {
      valid: false,
      format_valid: false,
      length_valid: false,
      local_valid: false,
      domain_valid: false
    };

    // Basic format validation
    result.format_valid = validator.isEmail(email);
    if (!result.format_valid) {
      return result;
    }

    // Length validation
    result.length_valid = email.length <= 254; // RFC 5321 limit
    if (!result.length_valid) {
      return result;
    }

    const [localPart, domain] = email.split('@');

    // Local part validation
    result.local_valid = localPart.length <= 64 && localPart.length > 0;
    if (!result.local_valid) {
      return result;
    }

    // Domain validation
    result.domain_valid = domain.length <= 253 && domain.length > 0;
    if (!result.domain_valid) {
      return result;
    }

    // Advanced syntax checks
    const advancedChecks = {
      no_consecutive_dots: !email.includes('..'),
      no_leading_dot: !localPart.startsWith('.'),
      no_trailing_dot: !localPart.endsWith('.'),
      valid_characters: /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)
    };

    result.advanced_checks = advancedChecks;
    result.valid = Object.values(advancedChecks).every(check => check);

    return result;
  }

  analyzeDomain(domain) {
    const result = {
      domain,
      is_disposable: this.disposableDomains.has(domain),
      is_webmail: this.webmailProviders.has(domain),
      is_free: this.freeProviders.has(domain),
      is_role_based: false,
      tld: ''
    };

    // Extract TLD
    const parts = domain.split('.');
    if (parts.length >= 2) {
      result.tld = parts[parts.length - 1];
    }

    // Check for common role-based patterns in the full email
    const roleBasedPatterns = [
      'admin', 'administrator', 'postmaster', 'hostmaster', 'webmaster',
      'noreply', 'no-reply', 'mailer-daemon', 'support', 'info',
      'contact', 'sales', 'marketing', 'help', 'service'
    ];

    // This will be checked at the email level, not just domain
    result.role_patterns = roleBasedPatterns;

    return result;
  }

  async validateMxRecords(domain) {
    const result = {
      valid: false,
      records: [],
      primary_mx: null,
      has_a_record: false,
      error: null
    };

    try {
      // Check MX records
      const mxRecords = await resolveMx(domain);
      
      if (mxRecords && mxRecords.length > 0) {
        // Sort by priority (lower number = higher priority)
        result.records = mxRecords
          .sort((a, b) => a.priority - b.priority)
          .map(record => ({
            exchange: record.exchange,
            priority: record.priority
          }));
        
        result.primary_mx = result.records[0].exchange;
        result.valid = true;
      }
    } catch (mxError) {
      result.error = mxError.message;
      
      // If no MX records, check for A record (some domains use A record for mail)
      try {
        const aRecords = await resolveA(domain);
        if (aRecords && aRecords.length > 0) {
          result.has_a_record = true;
          result.records = [{ exchange: domain, priority: 0 }];
          result.primary_mx = domain;
          result.valid = true;
        }
      } catch (aError) {
        result.error = `No MX or A records found: ${aError.message}`;
      }
    }

    return result;
  }

  async validateSmtp(email, mxHost) {
    const result = {
      valid: false,
      attempted: true,
      mx_host: mxHost,
      smtp_response: null,
      accepts_mail: false,
      error: null
    };

    return new Promise((resolve) => {
      const socket = new net.Socket();
      let step = 'connect';
      let responses = [];

      const cleanup = () => {
        socket.destroy();
        clearTimeout(timeoutId);
      };

      const timeoutId = setTimeout(() => {
        result.error = `SMTP timeout at step: ${step}`;
        cleanup();
        resolve(result);
      }, this.options.smtpTimeout);

      const sendCommand = (command, expectedCode = 250) => {
        return new Promise((cmdResolve) => {
          socket.write(command + '\r\n');
          
          const onData = (data) => {
            const response = data.toString().trim();
            responses.push(response);
            
            const code = parseInt(response.substring(0, 3));
            socket.removeListener('data', onData);
            cmdResolve({ code, response, success: code === expectedCode });
          };
          
          socket.on('data', onData);
        });
      };

      socket.connect(25, mxHost, async () => {
        try {
          // Wait for initial greeting
          await new Promise((greetResolve) => {
            socket.on('data', (data) => {
              const response = data.toString().trim();
              responses.push(response);
              greetResolve();
            });
          });

          step = 'helo';
          const heloResult = await sendCommand('HELO leadforge.ai', 250);
          if (!heloResult.success) {
            result.error = `HELO failed: ${heloResult.response}`;
            cleanup();
            return resolve(result);
          }

          step = 'mail_from';
          const mailFromResult = await sendCommand(`MAIL FROM:<${this.options.fromEmail}>`, 250);
          if (!mailFromResult.success) {
            result.error = `MAIL FROM failed: ${mailFromResult.response}`;
            cleanup();
            return resolve(result);
          }

          step = 'rcpt_to';
          const rcptToResult = await sendCommand(`RCPT TO:<${email}>`);
          
          // Check various success codes
          const successCodes = [250, 251, 252];
          result.accepts_mail = successCodes.includes(rcptToResult.code);
          result.valid = result.accepts_mail;
          result.smtp_response = rcptToResult.response;

          step = 'quit';
          await sendCommand('QUIT', 221);

          cleanup();
          resolve(result);
        } catch (error) {
          result.error = `SMTP error at ${step}: ${error.message}`;
          cleanup();
          resolve(result);
        }
      });

      socket.on('error', (error) => {
        result.error = `Socket error: ${error.message}`;
        cleanup();
        resolve(result);
      });
    });
  }

  calculateFinalResult(verificationResult) {
    const { checks } = verificationResult;
    let score = 0;
    let result = 'unknown';
    let reasons = [];

    // Syntax check (required)
    if (!checks.syntax.valid) {
      return { result: 'invalid', score: 0, reason: 'Invalid syntax' };
    }
    score += 0.2;

    // Domain analysis
    if (checks.domain.is_disposable) {
      score -= 0.3;
      reasons.push('disposable domain');
    }

    if (checks.domain.is_webmail) {
      score += 0.1; // Webmail is generally valid but lower confidence
      reasons.push('webmail provider');
    } else {
      score += 0.2; // Corporate email is higher confidence
    }

    // MX record validation
    if (checks.mx.valid) {
      score += 0.3;
    } else {
      return { result: 'invalid', score: 0, reason: 'No MX records' };
    }

    // SMTP validation (if performed)
    if (checks.smtp && checks.smtp.attempted) {
      if (checks.smtp.valid) {
        score += 0.4;
        reasons.push('SMTP verified');
      } else if (checks.smtp.error) {
        score += 0.1; // Partial credit if SMTP failed due to server issues
        reasons.push('SMTP check failed');
      } else {
        score -= 0.2;
        reasons.push('SMTP rejected');
      }
    } else {
      score += 0.2; // Default score if SMTP not checked
    }

    // Role-based email detection
    const email = verificationResult.email;
    const localPart = email.split('@')[0];
    const isRoleBased = checks.domain.role_patterns.some(pattern => 
      localPart.includes(pattern)
    );
    
    if (isRoleBased) {
      score -= 0.1;
      reasons.push('role-based email');
    }

    // Determine final result
    score = Math.max(0, Math.min(1, score)); // Clamp between 0 and 1

    if (score >= 0.8) {
      result = 'deliverable';
    } else if (score >= 0.5) {
      result = 'risky';
    } else if (score >= 0.2) {
      result = 'undeliverable';
    } else {
      result = 'invalid';
    }

    return {
      result,
      score: Math.round(score * 100) / 100, // Round to 2 decimal places
      reason: reasons.join(', ') || 'Email verification completed',
      is_role_based: isRoleBased,
      is_disposable: checks.domain.is_disposable,
      is_webmail: checks.domain.is_webmail,
      is_free: checks.domain.is_free
    };
  }

  async getCachedResult(email) {
    try {
      const result = await query(`
        SELECT * FROM email_verifications
        WHERE email = $1 AND expires_at > NOW()
        ORDER BY verified_at DESC
        LIMIT 1
      `, [email.toLowerCase()]);

      if (result.rows.length > 0) {
        const row = result.rows[0];
        return {
          email: row.email,
          result: this.mapDbResultToString(row),
          score: parseFloat(row.deliverability_score || 0),
          syntax_valid: row.syntax_valid,
          mx_record_valid: row.mx_record_valid,
          smtp_valid: row.smtp_valid,
          deliverability_score: parseFloat(row.deliverability_score || 0),
          risk_level: row.risk_level,
          provider: row.provider,
          disposable: row.disposable,
          catch_all: row.catch_all,
          timestamp: row.verified_at,
          cached: true
        };
      }

      return null;
    } catch (error) {
      logger.error('Error getting cached email verification:', error);
      return null;
    }
  }

  async cacheResult(verificationResult) {
    try {
      const expiresAt = new Date(Date.now() + this.options.cacheExpiry);
      
      await query(`
        INSERT INTO email_verifications (
          email, syntax_valid, mx_record_valid, smtp_valid, 
          deliverability_score, risk_level, provider, disposable, 
          catch_all, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (email) DO UPDATE SET
          syntax_valid = EXCLUDED.syntax_valid,
          mx_record_valid = EXCLUDED.mx_record_valid,
          smtp_valid = EXCLUDED.smtp_valid,
          deliverability_score = EXCLUDED.deliverability_score,
          risk_level = EXCLUDED.risk_level,
          provider = EXCLUDED.provider,
          disposable = EXCLUDED.disposable,
          catch_all = EXCLUDED.catch_all,
          verified_at = NOW(),
          expires_at = EXCLUDED.expires_at
      `, [
        verificationResult.email,
        verificationResult.checks?.syntax?.valid || false,
        verificationResult.checks?.mx?.valid || false,
        verificationResult.checks?.smtp?.valid || false,
        verificationResult.score || 0,
        this.mapScoreToRiskLevel(verificationResult.score),
        this.extractProvider(verificationResult.email),
        verificationResult.is_disposable || false,
        false, // catch_all - would need additional detection logic
        expiresAt
      ]);
    } catch (error) {
      logger.error('Error caching email verification result:', error);
    }
  }

  mapDbResultToString(row) {
    if (!row.syntax_valid) return 'invalid';
    if (!row.mx_record_valid) return 'invalid';
    
    const score = parseFloat(row.deliverability_score || 0);
    if (score >= 0.8) return 'deliverable';
    if (score >= 0.5) return 'risky';
    if (score >= 0.2) return 'undeliverable';
    return 'invalid';
  }

  mapScoreToRiskLevel(score) {
    if (score >= 0.8) return 'low';
    if (score >= 0.5) return 'medium';
    return 'high';
  }

  extractProvider(email) {
    const domain = email.split('@')[1];
    if (this.webmailProviders.has(domain)) return domain;
    return 'corporate';
  }

  // Batch verification for multiple emails
  async verifyEmailBatch(emails, options = {}) {
    const batchSize = options.batchSize || 10;
    const results = [];

    for (let i = 0; i < emails.length; i += batchSize) {
      const batch = emails.slice(i, i + batchSize);
      const batchPromises = batch.map(email => 
        this.verifyEmail(email, options).catch(error => ({
          email,
          error: true,
          result: 'unknown',
          score: 0,
          reason: error.message
        }))
      );

      const batchResults = await Promise.all(batchPromises);
      results.push(...batchResults);

      // Small delay between batches to avoid overwhelming servers
      if (i + batchSize < emails.length) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }

    return results;
  }

  // Get verification statistics
  async getStats() {
    try {
      const result = await query(`
        SELECT 
          COUNT(*) as total,
          COUNT(CASE WHEN syntax_valid = true THEN 1 END) as valid_syntax,
          COUNT(CASE WHEN mx_record_valid = true THEN 1 END) as valid_mx,
          COUNT(CASE WHEN smtp_valid = true THEN 1 END) as valid_smtp,
          AVG(deliverability_score) as avg_score,
          COUNT(CASE WHEN disposable = true THEN 1 END) as disposable_count
        FROM email_verifications
        WHERE verified_at > NOW() - INTERVAL '30 days'
      `);

      return result.rows[0];
    } catch (error) {
      logger.error('Error getting email verification stats:', error);
      return null;
    }
  }
}

module.exports = EmailVerifier;
