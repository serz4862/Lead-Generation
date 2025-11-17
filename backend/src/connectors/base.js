const axios = require('axios');
const logger = require('../utils/logger');
const { incrementApiCalls, observeApiCallDuration } = require('../monitoring/metrics');
const { query } = require('../database/connection');

/**
 * Base class for all external API connectors
 * Provides common functionality like rate limiting, error handling, and metrics
 */
class BaseConnector {
  constructor(name, options = {}) {
    this.name = name;
    this.options = {
      baseURL: options.baseURL,
      timeout: options.timeout || 30000,
      maxRetries: options.maxRetries || 3,
      retryDelay: options.retryDelay || 1000,
      rateLimit: options.rateLimit || { requests: 100, window: 60000 }, // 100 req/min
      ...options
    };
    
    this.rateLimitStore = new Map(); // In-memory rate limiting
    this.setupHttpClient();
  }

  setupHttpClient() {
    this.http = axios.create({
      baseURL: this.options.baseURL,
      timeout: this.options.timeout,
      headers: {
        'User-Agent': `LeadForge-Bot/1.0 (${this.name} connector)`,
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      }
    });

    // Request interceptor for rate limiting
    this.http.interceptors.request.use(async (config) => {
      await this.checkRateLimit();
      return config;
    });

    // Response interceptor for monitoring
    this.http.interceptors.response.use(
      (response) => {
        incrementApiCalls(this.name, 'success');
        return response;
      },
      (error) => {
        incrementApiCalls(this.name, 'error');
        return Promise.reject(error);
      }
    );
  }

  async checkRateLimit() {
    const now = Date.now();
    const windowStart = now - this.options.rateLimit.window;
    
    // Clean old entries
    const rateLimitKey = `${this.name}_requests`;
    let requests = this.rateLimitStore.get(rateLimitKey) || [];
    requests = requests.filter(timestamp => timestamp > windowStart);
    
    if (requests.length >= this.options.rateLimit.requests) {
      const oldestRequest = Math.min(...requests);
      const waitTime = oldestRequest + this.options.rateLimit.window - now;
      
      if (waitTime > 0) {
        logger.warn(`Rate limit hit for ${this.name}, waiting ${waitTime}ms`);
        await this.sleep(waitTime);
        return this.checkRateLimit(); // Recursive check after waiting
      }
    }
    
    requests.push(now);
    this.rateLimitStore.set(rateLimitKey, requests);
  }

  async makeRequest(method, url, data = null, options = {}) {
    const startTime = Date.now();
    let lastError;

    for (let attempt = 1; attempt <= this.options.maxRetries; attempt++) {
      try {
        const config = {
          method,
          url,
          ...options
        };

        if (data) {
          if (method.toLowerCase() === 'get') {
            config.params = data;
          } else {
            config.data = data;
          }
        }

        const response = await this.http(config);
        
        // Log successful request
        await this.logConnectorUsage(true, Date.now() - startTime);
        
        // Observe metrics
        observeApiCallDuration(this.name, (Date.now() - startTime) / 1000);
        
        return response.data;
      } catch (error) {
        lastError = error;
        
        // Log failed attempt
        await this.logConnectorUsage(false, Date.now() - startTime, error.message);
        
        // Check if we should retry
        if (attempt === this.options.maxRetries || !this.shouldRetry(error)) {
          break;
        }
        
        // Exponential backoff
        const delay = this.options.retryDelay * Math.pow(2, attempt - 1);
        logger.warn(`${this.name} request failed (attempt ${attempt}), retrying in ${delay}ms`);
        await this.sleep(delay);
      }
    }

    observeApiCallDuration(this.name, (Date.now() - startTime) / 1000);
    throw new ConnectorError(
      `${this.name} request failed after ${this.options.maxRetries} attempts: ${lastError.message}`,
      lastError.response?.status,
      lastError.response?.data
    );
  }

  shouldRetry(error) {
    // Retry on network errors and 5xx status codes
    if (!error.response) return true; // Network error
    
    const status = error.response.status;
    if (status >= 500) return true; // Server error
    if (status === 429) return true; // Rate limited
    
    return false; // Don't retry 4xx errors (except 429)
  }

  async logConnectorUsage(success, latencyMs, errorMessage = null) {
    try {
      await query(`
        INSERT INTO connector_logs (user_id, connector_name, action, success, latency_ms, error_message, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, NOW())
      `, [
        this.currentUserId || null, // Set by child classes
        this.name,
        this.currentAction || 'unknown',
        success,
        latencyMs,
        errorMessage
      ]);
    } catch (dbError) {
      logger.error('Failed to log connector usage:', dbError);
    }
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Abstract methods to be implemented by child classes
  async authenticate(credentials) {
    throw new Error('authenticate() must be implemented by child class');
  }

  async enrichLead(leadData) {
    throw new Error('enrichLead() must be implemented by child class');
  }

  async enrichCompany(companyData) {
    throw new Error('enrichCompany() must be implemented by child class');
  }

  async searchLeads(criteria) {
    throw new Error('searchLeads() must be implemented by child class');
  }

  async verifyEmail(email) {
    throw new Error('verifyEmail() must be implemented by child class');
  }

  // Helper method to set context for logging
  setContext(userId, action) {
    this.currentUserId = userId;
    this.currentAction = action;
  }

  // Validation helpers
  validateEmail(email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  validateDomain(domain) {
    const domainRegex = /^[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9]*\.([a-zA-Z]{2,}|xn--[a-zA-Z0-9]+)$/;
    return domainRegex.test(domain);
  }

  // Data sanitization
  sanitizeString(str, maxLength = 255) {
    if (!str || typeof str !== 'string') return '';
    return str.trim().substring(0, maxLength);
  }

  sanitizeUrl(url) {
    if (!url) return '';
    try {
      const parsedUrl = new URL(url);
      return parsedUrl.href;
    } catch {
      return '';
    }
  }

  // Response formatting
  formatResponse(data, confidence = 0.8) {
    return {
      success: true,
      data,
      confidence,
      timestamp: new Date().toISOString(),
      source: this.name
    };
  }

  formatError(message, code = 'UNKNOWN_ERROR') {
    return {
      success: false,
      error: {
        message,
        code,
        source: this.name,
        timestamp: new Date().toISOString()
      }
    };
  }
}

/**
 * Custom error class for connector-specific errors
 */
class ConnectorError extends Error {
  constructor(message, statusCode = null, responseData = null) {
    super(message);
    this.name = 'ConnectorError';
    this.statusCode = statusCode;
    this.responseData = responseData;
  }
}

/**
 * Connector registry for managing all connectors
 */
class ConnectorRegistry {
  constructor() {
    this.connectors = new Map();
  }

  register(name, connectorClass, options = {}) {
    this.connectors.set(name, { class: connectorClass, options });
    logger.info(`Registered connector: ${name}`);
  }

  async create(name, credentials) {
    const connector = this.connectors.get(name);
    if (!connector) {
      throw new Error(`Unknown connector: ${name}`);
    }

    const instance = new connector.class(name, connector.options);
    await instance.authenticate(credentials);
    return instance;
  }

  list() {
    return Array.from(this.connectors.keys());
  }

  has(name) {
    return this.connectors.has(name);
  }
}

// Global registry instance
const registry = new ConnectorRegistry();

module.exports = {
  BaseConnector,
  ConnectorError,
  ConnectorRegistry,
  registry
};
