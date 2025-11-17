const { registry } = require('./base');
const ClearbitConnector = require('./clearbit');
const HunterConnector = require('./hunter');
const { query } = require('../database/connection');
const logger = require('../utils/logger');
const { incrementEnrichments } = require('../monitoring/metrics');

/**
 * Connector Manager
 * Handles registration, orchestration, and management of all external API connectors
 */
class ConnectorManager {
  constructor() {
    this.connectorInstances = new Map();
    this.registerConnectors();
  }

  registerConnectors() {
    // Register all available connectors
    registry.register('clearbit', ClearbitConnector, {
      rateLimit: { requests: 600, window: 60000 }
    });
    
    registry.register('hunter', HunterConnector, {
      rateLimit: { requests: 100, window: 60000 }
    });

    logger.info('All connectors registered');
  }

  async getConnector(name, userId) {
    const instanceKey = `${name}_${userId}`;
    
    // Return cached instance if available
    if (this.connectorInstances.has(instanceKey)) {
      return this.connectorInstances.get(instanceKey);
    }

    // Get user's credentials for this connector
    const credentials = await this.getConnectorCredentials(userId, name);
    if (!credentials) {
      throw new Error(`No credentials found for ${name} connector`);
    }

    // Create new connector instance
    const connector = await registry.create(name, credentials);
    
    // Cache the instance
    this.connectorInstances.set(instanceKey, connector);
    
    logger.info(`Created connector instance: ${name} for user ${userId}`);
    return connector;
  }

  async getConnectorCredentials(userId, provider) {
    try {
      const result = await query(`
        SELECT credentials FROM integrations
        WHERE user_id = $1 AND provider = $2 AND status = 'connected'
      `, [userId, provider]);

      if (result.rows.length === 0) {
        return null;
      }

      // Decrypt credentials
      const encryptedCredentials = result.rows[0].credentials;
      return JSON.parse(this.decryptCredentials(encryptedCredentials));
    } catch (error) {
      logger.error(`Failed to get credentials for ${provider}:`, error);
      return null;
    }
  }

  async enrichLead(leadData, connectors = ['clearbit', 'hunter']) {
    const enrichmentResults = {};
    const errors = [];

    for (const connectorName of connectors) {
      try {
        const connector = await this.getConnector(connectorName, leadData.userId);
        const result = await connector.enrichLead(leadData);
        
        if (result.success) {
          enrichmentResults[connectorName] = result.data;
          incrementEnrichments(leadData.userId, connectorName);
        } else {
          errors.push({
            connector: connectorName,
            error: result.error
          });
        }
      } catch (error) {
        logger.error(`Enrichment failed for ${connectorName}:`, error);
        errors.push({
          connector: connectorName,
          error: { message: error.message, code: 'CONNECTION_ERROR' }
        });
      }
    }

    // Merge enrichment results
    const mergedData = this.mergeEnrichmentResults(enrichmentResults);
    
    return {
      success: Object.keys(enrichmentResults).length > 0,
      data: mergedData,
      sources: Object.keys(enrichmentResults),
      errors,
      confidence: this.calculateOverallConfidence(enrichmentResults)
    };
  }

  async enrichCompany(companyData, connectors = ['clearbit', 'hunter']) {
    const enrichmentResults = {};
    const errors = [];

    for (const connectorName of connectors) {
      try {
        const connector = await this.getConnector(connectorName, companyData.userId);
        const result = await connector.enrichCompany(companyData);
        
        if (result.success) {
          enrichmentResults[connectorName] = result.data;
        } else {
          errors.push({
            connector: connectorName,
            error: result.error
          });
        }
      } catch (error) {
        logger.error(`Company enrichment failed for ${connectorName}:`, error);
        errors.push({
          connector: connectorName,
          error: { message: error.message, code: 'CONNECTION_ERROR' }
        });
      }
    }

    // Merge enrichment results
    const mergedData = this.mergeEnrichmentResults(enrichmentResults);
    
    return {
      success: Object.keys(enrichmentResults).length > 0,
      data: mergedData,
      sources: Object.keys(enrichmentResults),
      errors,
      confidence: this.calculateOverallConfidence(enrichmentResults)
    };
  }

  async verifyEmail(email, userId, connectors = ['hunter']) {
    const verificationResults = {};
    const errors = [];

    for (const connectorName of connectors) {
      try {
        const connector = await this.getConnector(connectorName, userId);
        
        if (typeof connector.verifyEmail === 'function') {
          const result = await connector.verifyEmail(email);
          
          if (result.success) {
            verificationResults[connectorName] = result.data;
          } else if (result.error?.code !== 'NOT_SUPPORTED') {
            errors.push({
              connector: connectorName,
              error: result.error
            });
          }
        }
      } catch (error) {
        logger.error(`Email verification failed for ${connectorName}:`, error);
        errors.push({
          connector: connectorName,
          error: { message: error.message, code: 'CONNECTION_ERROR' }
        });
      }
    }

    // Use the best verification result
    const bestResult = this.getBestVerificationResult(verificationResults);
    
    return {
      success: Object.keys(verificationResults).length > 0,
      data: bestResult,
      sources: Object.keys(verificationResults),
      errors
    };
  }

  async searchLeads(criteria, connectors = ['hunter']) {
    const searchResults = {};
    const errors = [];

    for (const connectorName of connectors) {
      try {
        const connector = await this.getConnector(connectorName, criteria.userId);
        
        if (typeof connector.searchLeads === 'function') {
          const result = await connector.searchLeads(criteria);
          
          if (result.success) {
            searchResults[connectorName] = result.data;
          } else if (result.error?.code !== 'NOT_SUPPORTED') {
            errors.push({
              connector: connectorName,
              error: result.error
            });
          }
        }
      } catch (error) {
        logger.error(`Lead search failed for ${connectorName}:`, error);
        errors.push({
          connector: connectorName,
          error: { message: error.message, code: 'CONNECTION_ERROR' }
        });
      }
    }

    // Merge and deduplicate search results
    const mergedLeads = this.mergeSearchResults(searchResults);
    
    return {
      success: Object.keys(searchResults).length > 0,
      data: {
        leads: mergedLeads,
        total: mergedLeads.length,
        sources: Object.keys(searchResults)
      },
      errors
    };
  }

  mergeEnrichmentResults(results) {
    const merged = {};
    const priorities = {
      clearbit: 3,
      hunter: 2,
      default: 1
    };

    // Merge results based on priority
    Object.entries(results).forEach(([connector, data]) => {
      const priority = priorities[connector] || priorities.default;
      
      Object.entries(data).forEach(([field, value]) => {
        if (!merged[field] || (merged[field].priority || 0) < priority) {
          merged[field] = {
            value,
            source: connector,
            priority
          };
        }
      });
    });

    // Extract just the values
    const finalData = {};
    Object.entries(merged).forEach(([field, info]) => {
      finalData[field] = info.value;
    });

    return finalData;
  }

  mergeSearchResults(results) {
    const allLeads = [];
    const seenEmails = new Set();

    // Combine all leads from different sources
    Object.entries(results).forEach(([connector, data]) => {
      if (data.leads) {
        data.leads.forEach(lead => {
          // Deduplicate by email
          if (lead.email && !seenEmails.has(lead.email.toLowerCase())) {
            seenEmails.add(lead.email.toLowerCase());
            allLeads.push({
              ...lead,
              source_connector: connector
            });
          }
        });
      }
    });

    // Sort by confidence score
    return allLeads.sort((a, b) => (b.confidence_score || 0) - (a.confidence_score || 0));
  }

  getBestVerificationResult(results) {
    // Priority order for verification results
    const resultPriority = {
      'deliverable': 4,
      'risky': 3,
      'unknown': 2,
      'undeliverable': 1
    };

    let bestResult = null;
    let bestScore = -1;

    Object.entries(results).forEach(([connector, data]) => {
      const priority = resultPriority[data.result] || 0;
      const score = priority * 100 + (data.score || 0);
      
      if (score > bestScore) {
        bestScore = score;
        bestResult = {
          ...data,
          source: connector
        };
      }
    });

    return bestResult;
  }

  calculateOverallConfidence(results) {
    if (Object.keys(results).length === 0) return 0;

    // Calculate weighted average confidence
    let totalConfidence = 0;
    let totalWeight = 0;

    Object.entries(results).forEach(([connector, data]) => {
      const weight = connector === 'clearbit' ? 1.5 : 1.0;
      const confidence = this.extractConfidenceFromData(data);
      
      totalConfidence += confidence * weight;
      totalWeight += weight;
    });

    return totalWeight > 0 ? totalConfidence / totalWeight : 0.5;
  }

  extractConfidenceFromData(data) {
    // Count non-empty fields as confidence indicator
    let filledFields = 0;
    let totalFields = 0;

    Object.entries(data).forEach(([key, value]) => {
      totalFields++;
      if (value && value !== '' && value !== null && value !== undefined) {
        filledFields++;
      }
    });

    return totalFields > 0 ? 0.5 + (filledFields / totalFields) * 0.5 : 0.5;
  }

  // Decrypt credentials (same as in integrations.js)
  decryptCredentials(encryptedText) {
    const crypto = require('crypto');
    const algorithm = 'aes-256-gcm';
    const key = Buffer.from(process.env.ENCRYPTION_KEY || 'your-32-character-encryption-key!!', 'utf8');
    
    const textParts = encryptedText.split(':');
    const iv = Buffer.from(textParts.shift(), 'hex');
    const encryptedData = textParts.join(':');
    
    const decipher = crypto.createDecipher(algorithm, key);
    let decrypted = decipher.update(encryptedData, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    
    return decrypted;
  }

  // Test all connectors for a user
  async testConnectors(userId) {
    const results = {};

    for (const connectorName of registry.list()) {
      try {
        const connector = await this.getConnector(connectorName, userId);
        results[connectorName] = {
          status: 'connected',
          message: 'Connection successful'
        };
      } catch (error) {
        results[connectorName] = {
          status: 'error',
          message: error.message
        };
      }
    }

    return results;
  }

  // Get available connectors
  getAvailableConnectors() {
    return registry.list().map(name => ({
      name,
      features: this.getConnectorFeatures(name)
    }));
  }

  getConnectorFeatures(connectorName) {
    const features = {
      clearbit: ['lead_enrichment', 'company_enrichment'],
      hunter: ['email_finding', 'email_verification', 'domain_search', 'lead_search']
    };
    
    return features[connectorName] || [];
  }

  // Clear cached connector instances
  clearCache(userId = null) {
    if (userId) {
      // Clear cache for specific user
      for (const [key, connector] of this.connectorInstances.entries()) {
        if (key.endsWith(`_${userId}`)) {
          this.connectorInstances.delete(key);
        }
      }
    } else {
      // Clear all cache
      this.connectorInstances.clear();
    }
    
    logger.info(`Connector cache cleared${userId ? ` for user ${userId}` : ''}`);
  }
}

// Export singleton instance
const connectorManager = new ConnectorManager();

module.exports = {
  ConnectorManager,
  connectorManager
};
