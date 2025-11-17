const { BaseConnector, ConnectorError } = require('./base');
const logger = require('../utils/logger');

/**
 * Hunter.io API Connector
 * Provides email finding, verification, and domain search capabilities
 */
class HunterConnector extends BaseConnector {
  constructor(name = 'hunter', options = {}) {
    super(name, {
      baseURL: 'https://api.hunter.io/v2',
      timeout: 15000,
      maxRetries: 3,
      retryDelay: 1000,
      rateLimit: { requests: 100, window: 60000 }, // 100 requests per minute for free plan
      ...options
    });
  }

  async authenticate(credentials) {
    if (!credentials.api_key) {
      throw new ConnectorError('Hunter.io API key is required');
    }

    this.apiKey = credentials.api_key;

    // Test authentication with account info
    try {
      const response = await this.makeRequest('GET', '/account', {
        api_key: this.apiKey
      });

      if (response.data) {
        this.accountInfo = response.data;
        logger.info('Hunter.io authentication successful', {
          plan: response.data.plan_name,
          requests: response.data.requests.used + '/' + response.data.requests.available
        });
        return true;
      }

      throw new ConnectorError('Invalid response from Hunter.io');
    } catch (error) {
      if (error.response?.status === 401) {
        throw new ConnectorError('Invalid Hunter.io API key');
      }
      throw new ConnectorError(`Hunter.io authentication failed: ${error.message}`);
    }
  }

  async enrichLead(leadData) {
    this.setContext(leadData.userId, 'enrich_lead');
    
    const enrichedData = {};
    let confidence = 0.5;

    // Try to find email if not provided
    if (!leadData.email && leadData.first_name && leadData.last_name && leadData.company_domain) {
      const emailResult = await this.findEmail({
        first_name: leadData.first_name,
        last_name: leadData.last_name,
        domain: leadData.company_domain
      });

      if (emailResult.success && emailResult.data.email) {
        enrichedData.email = emailResult.data.email;
        enrichedData.email_confidence = emailResult.data.confidence || 0.8;
        confidence += 0.2;
      }
    }

    // Verify existing email
    if (leadData.email) {
      const verificationResult = await this.verifyEmail(leadData.email);
      if (verificationResult.success) {
        enrichedData.email_verified = verificationResult.data.result === 'deliverable';
        enrichedData.email_confidence = verificationResult.data.score || 0.8;
        enrichedData.email_verification_result = verificationResult.data.result;
        confidence += 0.1;
      }
    }

    // Search for additional emails from the company domain
    if (leadData.company_domain) {
      const domainSearchResult = await this.searchDomain(leadData.company_domain);
      if (domainSearchResult.success && domainSearchResult.data.emails) {
        enrichedData.company_emails = domainSearchResult.data.emails.slice(0, 5); // Top 5 emails
        enrichedData.company_email_pattern = domainSearchResult.data.pattern;
        confidence += 0.1;
      }
    }

    if (Object.keys(enrichedData).length === 0) {
      return this.formatError('No additional data found for lead', 'NO_DATA_FOUND');
    }

    logger.connector(this.name, 'enrich_lead', true, {
      email: leadData.email || 'not_provided',
      fieldsEnriched: Object.keys(enrichedData).length
    });

    return this.formatResponse(enrichedData, confidence);
  }

  async enrichCompany(companyData) {
    this.setContext(companyData.userId, 'enrich_company');
    
    const domain = companyData.domain || companyData.website;
    
    if (!domain) {
      return this.formatError('Domain is required for company enrichment', 'MISSING_DOMAIN');
    }

    const cleanDomain = this.extractDomain(domain);
    if (!this.validateDomain(cleanDomain)) {
      return this.formatError('Invalid domain format', 'INVALID_DOMAIN');
    }

    const domainSearchResult = await this.searchDomain(cleanDomain);
    if (!domainSearchResult.success) {
      return domainSearchResult;
    }

    const enrichedData = {
      domain: cleanDomain,
      email_pattern: domainSearchResult.data.pattern,
      emails_found: domainSearchResult.data.emails || [],
      email_count: domainSearchResult.data.emails?.length || 0,
      organization: domainSearchResult.data.organization,
      description: domainSearchResult.data.description,
      industry: domainSearchResult.data.industry,
      country: domainSearchResult.data.country,
      state: domainSearchResult.data.state,
      linkedin_url: domainSearchResult.data.linkedin,
      twitter_url: domainSearchResult.data.twitter,
      facebook_url: domainSearchResult.data.facebook,
      instagram_url: domainSearchResult.data.instagram,
      youtube_url: domainSearchResult.data.youtube
    };

    logger.connector(this.name, 'enrich_company', true, {
      domain: cleanDomain,
      emailsFound: enrichedData.email_count
    });

    return this.formatResponse(enrichedData, this.calculateDomainConfidence(domainSearchResult.data));
  }

  async searchLeads(criteria) {
    this.setContext(criteria.userId, 'search_leads');
    
    if (!criteria.domain && !criteria.company) {
      return this.formatError('Domain or company name is required for lead search', 'MISSING_CRITERIA');
    }

    const searchParams = {
      api_key: this.apiKey
    };

    if (criteria.domain) {
      searchParams.domain = this.extractDomain(criteria.domain);
    }
    if (criteria.company) {
      searchParams.company = criteria.company;
    }
    if (criteria.limit) {
      searchParams.limit = Math.min(criteria.limit, 100); // Hunter.io max is 100
    }
    if (criteria.offset) {
      searchParams.offset = criteria.offset;
    }

    try {
      const response = await this.makeRequest('GET', '/domain-search', searchParams);
      
      if (!response.data) {
        return this.formatError('No data returned from Hunter.io', 'NO_DATA');
      }

      const leads = this.parseHunterEmails(response.data.emails || []);
      
      logger.connector(this.name, 'search_leads', true, {
        domain: searchParams.domain,
        leadsFound: leads.length
      });

      return this.formatResponse({
        leads,
        total: response.meta?.results || leads.length,
        domain: response.data.domain,
        organization: response.data.organization
      });
    } catch (error) {
      logger.error('Hunter.io lead search failed:', error);
      return this.formatError(error.message, 'SEARCH_FAILED');
    }
  }

  async verifyEmail(email) {
    this.setContext(null, 'verify_email');
    
    if (!email || !this.validateEmail(email)) {
      return this.formatError('Valid email is required for verification', 'INVALID_EMAIL');
    }

    try {
      const response = await this.makeRequest('GET', '/email-verifier', {
        email: email,
        api_key: this.apiKey
      });

      if (!response.data) {
        return this.formatError('No verification data returned', 'NO_DATA');
      }

      const verification = response.data;
      const result = {
        email: verification.email,
        result: verification.result, // deliverable, undeliverable, risky, unknown
        score: verification.score || 0,
        regexp: verification.regexp || false,
        gibberish: verification.gibberish || false,
        disposable: verification.disposable || false,
        webmail: verification.webmail || false,
        mx_records: verification.mx_records || false,
        smtp_server: verification.smtp_server || false,
        smtp_check: verification.smtp_check || false,
        accept_all: verification.accept_all || false,
        block: verification.block || false,
        sources: verification.sources || []
      };

      logger.connector(this.name, 'verify_email', true, {
        email,
        result: result.result,
        score: result.score
      });

      return this.formatResponse(result, this.calculateVerificationConfidence(result));
    } catch (error) {
      logger.error('Hunter.io email verification failed:', error);
      return this.formatError(error.message, 'VERIFICATION_FAILED');
    }
  }

  async findEmail(params) {
    this.setContext(params.userId, 'find_email');
    
    if (!params.domain || !params.first_name || !params.last_name) {
      return this.formatError('Domain, first name, and last name are required', 'MISSING_PARAMS');
    }

    try {
      const response = await this.makeRequest('GET', '/email-finder', {
        domain: this.extractDomain(params.domain),
        first_name: params.first_name,
        last_name: params.last_name,
        api_key: this.apiKey
      });

      if (!response.data) {
        return this.formatError('No email found', 'EMAIL_NOT_FOUND');
      }

      const result = {
        email: response.data.email,
        first_name: response.data.first_name,
        last_name: response.data.last_name,
        position: response.data.position,
        company: response.data.company,
        linkedin_url: response.data.linkedin_url,
        twitter_url: response.data.twitter_url,
        confidence: response.data.confidence || 0,
        sources: response.data.sources || []
      };

      logger.connector(this.name, 'find_email', true, {
        domain: params.domain,
        name: `${params.first_name} ${params.last_name}`,
        found: !!result.email
      });

      return this.formatResponse(result, result.confidence / 100);
    } catch (error) {
      if (error.response?.status === 404) {
        return this.formatError('Email not found', 'EMAIL_NOT_FOUND');
      }
      logger.error('Hunter.io email finder failed:', error);
      return this.formatError(error.message, 'FIND_FAILED');
    }
  }

  async searchDomain(domain) {
    this.setContext(null, 'search_domain');
    
    const cleanDomain = this.extractDomain(domain);
    if (!this.validateDomain(cleanDomain)) {
      return this.formatError('Invalid domain format', 'INVALID_DOMAIN');
    }

    try {
      const response = await this.makeRequest('GET', '/domain-search', {
        domain: cleanDomain,
        api_key: this.apiKey,
        limit: 100 // Maximum for Hunter.io
      });

      if (!response.data) {
        return this.formatError('No domain data found', 'DOMAIN_NOT_FOUND');
      }

      const data = response.data;
      const result = {
        domain: data.domain,
        disposable: data.disposable || false,
        webmail: data.webmail || false,
        pattern: data.pattern,
        organization: data.organization,
        description: data.description,
        industry: data.industry,
        country: data.country,
        state: data.state,
        emails: this.parseHunterEmails(data.emails || []),
        linkedin: data.linkedin,
        twitter: data.twitter,
        facebook: data.facebook,
        instagram: data.instagram,
        youtube: data.youtube
      };

      logger.connector(this.name, 'search_domain', true, {
        domain: cleanDomain,
        emailsFound: result.emails.length
      });

      return this.formatResponse(result, this.calculateDomainConfidence(data));
    } catch (error) {
      if (error.response?.status === 404) {
        return this.formatError('Domain not found', 'DOMAIN_NOT_FOUND');
      }
      logger.error('Hunter.io domain search failed:', error);
      return this.formatError(error.message, 'SEARCH_FAILED');
    }
  }

  // Parse Hunter.io email format to our lead format
  parseHunterEmails(emails) {
    return emails.map(email => ({
      id: `hunter_${email.value?.replace(/[^a-zA-Z0-9]/g, '_')}_${Date.now()}`,
      first_name: email.first_name,
      last_name: email.last_name,
      full_name: `${email.first_name || ''} ${email.last_name || ''}`.trim(),
      email: email.value,
      title: email.position,
      department: email.department,
      linkedin_url: email.linkedin,
      twitter_url: email.twitter,
      phone: email.phone_number,
      confidence_score: (email.confidence || 0) / 100,
      source_url: 'hunter.io',
      crawl_timestamp: new Date().toISOString(),
      provenance: {
        connectors: ['hunter'],
        connector_logs: [{
          name: 'hunter',
          timestamp: new Date().toISOString(),
          success: true
        }]
      }
    }));
  }

  // Calculate confidence based on verification result
  calculateVerificationConfidence(verification) {
    switch (verification.result) {
      case 'deliverable':
        return Math.max(0.8, verification.score / 100);
      case 'risky':
        return Math.max(0.5, verification.score / 100);
      case 'undeliverable':
        return Math.min(0.3, verification.score / 100);
      default:
        return 0.5;
    }
  }

  // Calculate confidence based on domain search data
  calculateDomainConfidence(data) {
    let confidence = 0.5;
    
    if (data.organization) confidence += 0.1;
    if (data.pattern) confidence += 0.1;
    if (data.emails && data.emails.length > 0) confidence += 0.2;
    if (data.linkedin) confidence += 0.05;
    if (data.industry) confidence += 0.05;
    
    return Math.min(1.0, confidence);
  }

  // Extract domain from URL
  extractDomain(url) {
    if (!url) return '';
    
    // Remove protocol and www
    let domain = url.replace(/^https?:\/\//, '').replace(/^www\./, '');
    
    // Remove path and query parameters
    domain = domain.split('/')[0].split('?')[0];
    
    return domain.toLowerCase();
  }

  // Get account usage information
  async getAccountInfo() {
    try {
      const response = await this.makeRequest('GET', '/account', {
        api_key: this.apiKey
      });

      return {
        plan: response.data.plan_name,
        requests_used: response.data.requests.used,
        requests_available: response.data.requests.available,
        reset_date: response.data.reset_date
      };
    } catch (error) {
      logger.error('Failed to get Hunter.io account info:', error);
      return null;
    }
  }
}

module.exports = HunterConnector;
