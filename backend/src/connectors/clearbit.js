const { BaseConnector, ConnectorError } = require('./base');
const logger = require('../utils/logger');

/**
 * Clearbit API Connector
 * Provides lead and company enrichment using Clearbit's Enrichment API
 */
class ClearbitConnector extends BaseConnector {
  constructor(name = 'clearbit', options = {}) {
    super(name, {
      baseURL: 'https://person-stream.clearbit.com',
      timeout: 15000,
      maxRetries: 3,
      retryDelay: 1000,
      rateLimit: { requests: 600, window: 60000 }, // 600 requests per minute
      ...options
    });
    
    this.enrichmentBaseURL = 'https://person-stream.clearbit.com';
    this.companyBaseURL = 'https://company-stream.clearbit.com';
  }

  async authenticate(credentials) {
    if (!credentials.api_key) {
      throw new ConnectorError('Clearbit API key is required');
    }

    this.apiKey = credentials.api_key;
    
    // Set authorization header
    this.http.defaults.headers.common['Authorization'] = `Bearer ${this.apiKey}`;

    // Test authentication with a simple request
    try {
      await this.http.get('/v1/people/find', {
        params: { email: 'test@clearbit.com' }
      });
      
      logger.info('Clearbit authentication successful');
      return true;
    } catch (error) {
      if (error.response?.status === 401) {
        throw new ConnectorError('Invalid Clearbit API key');
      }
      // Other errors might be due to test email not found, which is OK
      logger.info('Clearbit authentication test completed');
      return true;
    }
  }

  async enrichLead(leadData) {
    this.setContext(leadData.userId, 'enrich_lead');
    
    if (!leadData.email) {
      return this.formatError('Email is required for lead enrichment', 'MISSING_EMAIL');
    }

    if (!this.validateEmail(leadData.email)) {
      return this.formatError('Invalid email format', 'INVALID_EMAIL');
    }

    try {
      const response = await this.makeRequest('GET', '/v1/people/find', {
        email: leadData.email
      });

      if (!response || !response.id) {
        return this.formatError('Lead not found in Clearbit database', 'NOT_FOUND');
      }

      const enrichedData = this.parseClearbitPerson(response);
      
      logger.connector(this.name, 'enrich_lead', true, {
        email: leadData.email,
        fieldsEnriched: Object.keys(enrichedData).length
      });

      return this.formatResponse(enrichedData, this.calculateConfidence(response));
    } catch (error) {
      if (error.response?.status === 404) {
        return this.formatError('Lead not found in Clearbit database', 'NOT_FOUND');
      }
      
      logger.error('Clearbit lead enrichment failed:', error);
      return this.formatError(error.message, 'ENRICHMENT_FAILED');
    }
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

    try {
      const response = await this.makeRequest('GET', '/v1/companies/find', {
        domain: cleanDomain
      }, {
        baseURL: this.companyBaseURL
      });

      if (!response || !response.id) {
        return this.formatError('Company not found in Clearbit database', 'NOT_FOUND');
      }

      const enrichedData = this.parseClearbitCompany(response);
      
      logger.connector(this.name, 'enrich_company', true, {
        domain: cleanDomain,
        fieldsEnriched: Object.keys(enrichedData).length
      });

      return this.formatResponse(enrichedData, this.calculateConfidence(response));
    } catch (error) {
      if (error.response?.status === 404) {
        return this.formatError('Company not found in Clearbit database', 'NOT_FOUND');
      }
      
      logger.error('Clearbit company enrichment failed:', error);
      return this.formatError(error.message, 'ENRICHMENT_FAILED');
    }
  }

  async searchLeads(criteria) {
    this.setContext(criteria.userId, 'search_leads');
    
    // Clearbit doesn't have a direct search API for leads
    // This would typically use their Prospector API if available
    return this.formatError('Lead search not supported by Clearbit connector', 'NOT_SUPPORTED');
  }

  async verifyEmail(email) {
    // Clearbit doesn't provide email verification
    // This would be handled by a dedicated email verification service
    return this.formatError('Email verification not supported by Clearbit connector', 'NOT_SUPPORTED');
  }

  // Parse Clearbit person response
  parseClearbitPerson(person) {
    const enrichedData = {};

    // Basic information
    if (person.name?.givenName) {
      enrichedData.first_name = this.sanitizeString(person.name.givenName);
    }
    if (person.name?.familyName) {
      enrichedData.last_name = this.sanitizeString(person.name.familyName);
    }
    if (person.name?.fullName) {
      enrichedData.full_name = this.sanitizeString(person.name.fullName);
    }

    // Professional information
    if (person.employment?.title) {
      enrichedData.title = this.sanitizeString(person.employment.title);
    }
    if (person.employment?.name) {
      enrichedData.company = this.sanitizeString(person.employment.name);
    }
    if (person.employment?.domain) {
      enrichedData.company_domain = this.sanitizeString(person.employment.domain);
    }
    if (person.employment?.role) {
      enrichedData.department = this.sanitizeString(person.employment.role);
    }

    // Contact information
    if (person.bio) {
      enrichedData.bio = this.sanitizeString(person.bio, 1000);
    }
    if (person.location) {
      enrichedData.location = this.sanitizeString(person.location);
    }

    // Social profiles
    if (person.linkedin?.handle) {
      enrichedData.linkedin_url = `https://linkedin.com/in/${person.linkedin.handle}`;
    }
    if (person.twitter?.handle) {
      enrichedData.twitter_url = `https://twitter.com/${person.twitter.handle}`;
    }
    if (person.github?.handle) {
      enrichedData.github_url = `https://github.com/${person.github.handle}`;
    }

    // Avatar
    if (person.avatar) {
      enrichedData.avatar_url = this.sanitizeUrl(person.avatar);
    }

    // Company information (if available)
    if (person.company) {
      const company = this.parseClearbitCompany(person.company);
      Object.keys(company).forEach(key => {
        enrichedData[`company_${key}`] = company[key];
      });
    }

    return enrichedData;
  }

  // Parse Clearbit company response
  parseClearbitCompany(company) {
    const enrichedData = {};

    // Basic company information
    if (company.name) {
      enrichedData.name = this.sanitizeString(company.name);
    }
    if (company.domain) {
      enrichedData.domain = this.sanitizeString(company.domain);
    }
    if (company.description) {
      enrichedData.description = this.sanitizeString(company.description, 1000);
    }

    // Company details
    if (company.foundedYear) {
      enrichedData.founded_year = company.foundedYear;
    }
    if (company.employees) {
      enrichedData.employee_count = company.employees;
    }
    if (company.metrics?.employees) {
      enrichedData.employee_count = company.metrics.employees;
    }
    if (company.metrics?.annualRevenue) {
      enrichedData.revenue_estimate = company.metrics.annualRevenue;
    }

    // Industry and category
    if (company.category?.industry) {
      enrichedData.industry = this.sanitizeString(company.category.industry);
    }
    if (company.category?.sector) {
      enrichedData.sector = this.sanitizeString(company.category.sector);
    }
    if (company.tags) {
      enrichedData.tags = company.tags.map(tag => this.sanitizeString(tag));
    }

    // Location
    if (company.location) {
      enrichedData.headquarters_location = this.sanitizeString(company.location);
    }
    if (company.geo?.city && company.geo?.state) {
      enrichedData.headquarters_location = `${company.geo.city}, ${company.geo.state}`;
    }

    // Online presence
    if (company.site?.url) {
      enrichedData.website_url = this.sanitizeUrl(company.site.url);
    }
    if (company.linkedin?.handle) {
      enrichedData.linkedin_url = `https://linkedin.com/company/${company.linkedin.handle}`;
    }
    if (company.twitter?.handle) {
      enrichedData.twitter_url = `https://twitter.com/${company.twitter.handle}`;
    }
    if (company.facebook?.handle) {
      enrichedData.facebook_url = `https://facebook.com/${company.facebook.handle}`;
    }

    // Logo
    if (company.logo) {
      enrichedData.logo_url = this.sanitizeUrl(company.logo);
    }

    // Technologies
    if (company.tech) {
      enrichedData.technologies = company.tech;
    }

    return enrichedData;
  }

  // Calculate confidence score based on data completeness
  calculateConfidence(data) {
    let score = 0.5; // Base score
    
    // Person data scoring
    if (data.name?.fullName) score += 0.1;
    if (data.employment?.title) score += 0.1;
    if (data.employment?.name) score += 0.1;
    if (data.location) score += 0.05;
    if (data.linkedin?.handle) score += 0.1;
    if (data.avatar) score += 0.05;
    
    // Company data scoring
    if (data.company?.name) score += 0.05;
    if (data.company?.description) score += 0.05;
    
    return Math.min(1.0, score);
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
}

module.exports = ClearbitConnector;
