const LeadScraper = require('./leadScraper');
const logger = require('../utils/logger');

/**
 * Scraper Manager
 * Manages and orchestrates all web scraping operations
 */
class ScraperManager {
  constructor() {
    this.scrapers = new Map();
    this.activeScrapingJobs = new Map();
    this.maxConcurrentJobs = 5;
  }

  async getLeadScraper(options = {}) {
    const scraperId = 'lead_scraper';
    
    if (!this.scrapers.has(scraperId)) {
      const scraper = new LeadScraper({
        userAgent: 'LeadForge Bot 1.0 (+https://leadforge.ai/bot)',
        timeout: 30000,
        maxRetries: 3,
        requestDelay: 2000, // 2 seconds between requests
        maxConcurrent: 2,
        respectRobotsTxt: true,
        headless: true,
        ...options
      });

      await scraper.initialize();
      this.scrapers.set(scraperId, scraper);
      logger.info('Lead scraper initialized');
    }

    return this.scrapers.get(scraperId);
  }

  async scrapeCompanyLeads(domain, userId, options = {}) {
    const jobId = `scrape_${domain}_${Date.now()}`;
    
    // Check if we're already scraping this domain
    if (this.activeScrapingJobs.has(domain)) {
      throw new Error(`Scraping already in progress for domain: ${domain}`);
    }

    // Check concurrent job limit
    if (this.activeScrapingJobs.size >= this.maxConcurrentJobs) {
      throw new Error('Maximum concurrent scraping jobs reached. Please try again later.');
    }

    const job = {
      id: jobId,
      domain,
      userId,
      status: 'running',
      startTime: new Date(),
      progress: 0
    };

    this.activeScrapingJobs.set(domain, job);

    try {
      logger.info(`Starting lead scraping job: ${jobId} for domain: ${domain}`);

      const scraper = await this.getLeadScraper();
      
      // Update progress
      job.progress = 10;

      const results = await scraper.scrapeCompanyLeads(domain, {
        maxPages: options.maxPages || 5,
        ...options
      });

      // Update progress
      job.progress = 90;

      // Process and validate results
      const processedResults = await this.processScrapingResults(results, userId);

      job.status = 'completed';
      job.endTime = new Date();
      job.progress = 100;
      job.results = processedResults;

      logger.info(`Lead scraping completed: ${jobId}`, {
        domain,
        leadsFound: processedResults.leads.length,
        pagesScraped: processedResults.pages_scraped.length,
        errors: processedResults.errors.length
      });

      return processedResults;
    } catch (error) {
      job.status = 'failed';
      job.endTime = new Date();
      job.error = error.message;

      logger.error(`Lead scraping failed: ${jobId}`, {
        domain,
        error: error.message
      });

      throw error;
    } finally {
      // Clean up job after some time
      setTimeout(() => {
        this.activeScrapingJobs.delete(domain);
      }, 60000); // Keep job info for 1 minute
    }
  }

  async processScrapingResults(results, userId) {
    // Add user context to leads
    results.leads.forEach(lead => {
      lead.user_id = userId;
      lead.search_job_id = null; // Will be set if this is part of a search job
      
      // Ensure all required fields are present
      if (!lead.id) {
        lead.id = `scraped_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      }

      // Parse name if not already done
      if (lead.full_name && (!lead.first_name || !lead.last_name)) {
        const nameParts = this.parsePersonName(lead.full_name);
        lead.first_name = lead.first_name || nameParts.first;
        lead.last_name = lead.last_name || nameParts.last;
      }

      // Ensure confidence score is within valid range
      if (!lead.confidence_score || lead.confidence_score < 0 || lead.confidence_score > 1) {
        lead.confidence_score = 0.5;
      }

      // Add default provenance if missing
      if (!lead.provenance) {
        lead.provenance = {
          connectors: ['web_scraper'],
          connector_logs: [{
            name: 'web_scraper',
            timestamp: new Date().toISOString(),
            success: true
          }]
        };
      }
    });

    // Filter out invalid leads
    results.leads = results.leads.filter(lead => this.isValidLead(lead));

    // Sort by confidence score
    results.leads.sort((a, b) => (b.confidence_score || 0) - (a.confidence_score || 0));

    return results;
  }

  parsePersonName(fullName) {
    const parts = fullName.trim().split(/\s+/);
    
    if (parts.length === 1) {
      return { first: parts[0], last: '' };
    } else if (parts.length === 2) {
      return { first: parts[0], last: parts[1] };
    } else {
      return { 
        first: parts[0], 
        last: parts[parts.length - 1]
      };
    }
  }

  isValidLead(lead) {
    // Must have at least a name or email
    if (!lead.full_name && !lead.email) return false;
    
    // Email must be valid if present
    if (lead.email && !this.validateEmail(lead.email)) return false;
    
    // Must have confidence score
    if (typeof lead.confidence_score !== 'number') return false;
    
    return true;
  }

  validateEmail(email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  async getJobStatus(domain) {
    return this.activeScrapingJobs.get(domain) || null;
  }

  async getAllActiveJobs() {
    return Array.from(this.activeScrapingJobs.values());
  }

  async cancelJob(domain) {
    const job = this.activeScrapingJobs.get(domain);
    if (job && job.status === 'running') {
      job.status = 'cancelled';
      job.endTime = new Date();
      
      // Note: In a full implementation, we would need to actually
      // cancel the underlying scraping operation
      
      logger.info(`Scraping job cancelled: ${job.id}`);
      return true;
    }
    return false;
  }

  async testScrapability(domain) {
    try {
      const scraper = await this.getLeadScraper();
      const normalizedUrl = domain.startsWith('http') ? domain : `https://${domain}`;
      
      // Check robots.txt
      const robotsCheck = await scraper.checkRobotsTxt(normalizedUrl);
      
      if (!robotsCheck.allowed) {
        return {
          scrapable: false,
          reason: robotsCheck.reason,
          robotsUrl: robotsCheck.robotsUrl
        };
      }

      // Try to access the homepage
      const testData = await scraper.scrapeUrl(normalizedUrl, {
        method: 'axios',
        timeout: 10000
      });

      if (testData.statusCode !== 200) {
        return {
          scrapable: false,
          reason: `HTTP ${testData.statusCode} error`,
          statusCode: testData.statusCode
        };
      }

      // Check if site has anti-bot protection
      const hasAntiBot = this.detectAntiBotProtection(testData.html);
      
      return {
        scrapable: true,
        hasAntiBot,
        title: testData.title,
        statusCode: testData.statusCode,
        robotsCheck
      };
    } catch (error) {
      return {
        scrapable: false,
        reason: error.message,
        error: true
      };
    }
  }

  detectAntiBotProtection(html) {
    const antiBotSignatures = [
      'cloudflare',
      'checking your browser',
      'enable javascript',
      'captcha',
      'bot protection',
      'ddos protection',
      'please wait'
    ];

    const lowerHtml = html.toLowerCase();
    return antiBotSignatures.some(signature => lowerHtml.includes(signature));
  }

  async getScrapingMetrics() {
    const scrapers = Array.from(this.scrapers.values());
    const metrics = {
      totalScrapers: scrapers.length,
      activeJobs: this.activeScrapingJobs.size,
      maxConcurrentJobs: this.maxConcurrentJobs
    };

    // Get metrics from each scraper
    scrapers.forEach((scraper, index) => {
      if (typeof scraper.getMetrics === 'function') {
        metrics[`scraper_${index}`] = scraper.getMetrics();
      }
    });

    return metrics;
  }

  async cleanup() {
    // Close all scrapers
    for (const [id, scraper] of this.scrapers.entries()) {
      try {
        if (typeof scraper.close === 'function') {
          await scraper.close();
        }
        logger.info(`Scraper ${id} closed`);
      } catch (error) {
        logger.error(`Error closing scraper ${id}:`, error);
      }
    }

    this.scrapers.clear();
    this.activeScrapingJobs.clear();
    
    logger.info('Scraper manager cleanup completed');
  }

  // Clear caches for all scrapers
  async clearCaches() {
    for (const scraper of this.scrapers.values()) {
      if (typeof scraper.clearCaches === 'function') {
        scraper.clearCaches();
      }
    }
    
    logger.info('All scraper caches cleared');
  }

  // Get scraping statistics
  getStatistics() {
    const jobs = Array.from(this.activeScrapingJobs.values());
    
    return {
      totalJobs: jobs.length,
      runningJobs: jobs.filter(job => job.status === 'running').length,
      completedJobs: jobs.filter(job => job.status === 'completed').length,
      failedJobs: jobs.filter(job => job.status === 'failed').length,
      cancelledJobs: jobs.filter(job => job.status === 'cancelled').length,
      averageJobDuration: this.calculateAverageJobDuration(jobs)
    };
  }

  calculateAverageJobDuration(jobs) {
    const completedJobs = jobs.filter(job => job.status === 'completed' && job.startTime && job.endTime);
    
    if (completedJobs.length === 0) return 0;
    
    const totalDuration = completedJobs.reduce((sum, job) => {
      return sum + (job.endTime.getTime() - job.startTime.getTime());
    }, 0);
    
    return Math.round(totalDuration / completedJobs.length / 1000); // Return in seconds
  }
}

// Export singleton instance
const scraperManager = new ScraperManager();

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, cleaning up scrapers...');
  await scraperManager.cleanup();
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, cleaning up scrapers...');
  await scraperManager.cleanup();
});

module.exports = {
  ScraperManager,
  scraperManager
};
