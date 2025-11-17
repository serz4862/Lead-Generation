const puppeteer = require('puppeteer');
const robotsParser = require('robots-parser');
const axios = require('axios');
const cheerio = require('cheerio');
const logger = require('../utils/logger');
const { URL } = require('url');

/**
 * Base Web Scraper
 * Provides compliant web scraping with robots.txt checking, rate limiting, and error handling
 */
class BaseScraper {
  constructor(options = {}) {
    this.options = {
      userAgent: options.userAgent || 'LeadForge Bot 1.0',
      timeout: options.timeout || 30000,
      maxRetries: options.maxRetries || 3,
      retryDelay: options.retryDelay || 1000,
      requestDelay: options.requestDelay || 1000, // 1 second between requests
      respectRobotsTxt: options.respectRobotsTxt !== false, // Default true
      maxConcurrent: options.maxConcurrent || 3,
      headless: options.headless !== false, // Default true
      viewport: options.viewport || { width: 1920, height: 1080 },
      ...options
    };

    this.robotsCache = new Map();
    this.requestQueue = [];
    this.activeRequests = 0;
    this.browser = null;
    this.isProcessingQueue = false;
  }

  async initialize() {
    try {
      this.browser = await puppeteer.launch({
        headless: this.options.headless,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas',
          '--no-first-run',
          '--no-zygote',
          '--disable-gpu'
        ]
      });

      logger.info('Browser initialized for scraping');
      this.startRequestProcessor();
    } catch (error) {
      logger.error('Failed to initialize browser:', error);
      throw error;
    }
  }

  async close() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      logger.info('Browser closed');
    }
  }

  async checkRobotsTxt(url) {
    if (!this.options.respectRobotsTxt) {
      return { allowed: true, reason: 'robots.txt checking disabled' };
    }

    try {
      const urlObj = new URL(url);
      const robotsUrl = `${urlObj.protocol}//${urlObj.host}/robots.txt`;
      const cacheKey = `${urlObj.protocol}//${urlObj.host}`;

      // Check cache first
      if (this.robotsCache.has(cacheKey)) {
        const robots = this.robotsCache.get(cacheKey);
        const allowed = robots.isAllowed(url, this.options.userAgent);
        return { 
          allowed, 
          reason: allowed ? 'Allowed by robots.txt' : 'Disallowed by robots.txt',
          robotsUrl 
        };
      }

      // Fetch robots.txt
      const response = await axios.get(robotsUrl, {
        timeout: 5000,
        headers: { 'User-Agent': this.options.userAgent }
      });

      const robots = robotsParser(robotsUrl, response.data);
      this.robotsCache.set(cacheKey, robots);

      const allowed = robots.isAllowed(url, this.options.userAgent);
      
      logger.info('Robots.txt check completed', {
        url: robotsUrl,
        targetUrl: url,
        allowed
      });

      return { 
        allowed, 
        reason: allowed ? 'Allowed by robots.txt' : 'Disallowed by robots.txt',
        robotsUrl 
      };
    } catch (error) {
      // If robots.txt is not accessible, allow by default but log warning
      logger.warn('Could not fetch robots.txt, allowing by default', {
        url,
        error: error.message
      });
      
      return { 
        allowed: true, 
        reason: 'robots.txt not accessible, allowing by default',
        error: error.message 
      };
    }
  }

  async scrapeUrl(url, options = {}) {
    return new Promise((resolve, reject) => {
      this.requestQueue.push({
        url,
        options,
        resolve,
        reject,
        timestamp: Date.now()
      });

      if (!this.isProcessingQueue) {
        this.processRequestQueue();
      }
    });
  }

  async processRequestQueue() {
    if (this.isProcessingQueue) return;
    
    this.isProcessingQueue = true;

    while (this.requestQueue.length > 0 && this.activeRequests < this.options.maxConcurrent) {
      const request = this.requestQueue.shift();
      this.activeRequests++;

      this.processRequest(request)
        .finally(() => {
          this.activeRequests--;
        });

      // Rate limiting delay
      if (this.requestQueue.length > 0) {
        await this.sleep(this.options.requestDelay);
      }
    }

    this.isProcessingQueue = false;

    // Continue processing if there are more requests
    if (this.requestQueue.length > 0) {
      setTimeout(() => this.processRequestQueue(), this.options.requestDelay);
    }
  }

  async processRequest(request) {
    const { url, options, resolve, reject } = request;

    try {
      // Check robots.txt
      const robotsCheck = await this.checkRobotsTxt(url);
      if (!robotsCheck.allowed) {
        return reject(new Error(`Scraping not allowed: ${robotsCheck.reason}`));
      }

      // Perform the actual scraping
      const result = await this.performScrape(url, options);
      
      logger.info('Scraping completed successfully', {
        url,
        dataLength: result.html?.length || 0
      });

      resolve(result);
    } catch (error) {
      logger.error('Scraping failed:', {
        url,
        error: error.message
      });
      reject(error);
    }
  }

  async performScrape(url, options = {}) {
    const method = options.method || 'puppeteer';
    
    if (method === 'puppeteer') {
      return await this.scrapeWithPuppeteer(url, options);
    } else {
      return await this.scrapeWithAxios(url, options);
    }
  }

  async scrapeWithPuppeteer(url, options = {}) {
    if (!this.browser) {
      throw new Error('Browser not initialized. Call initialize() first.');
    }

    const page = await this.browser.newPage();
    
    try {
      // Set user agent
      await page.setUserAgent(this.options.userAgent);
      
      // Set viewport
      await page.setViewport(this.options.viewport);

      // Set timeout
      page.setDefaultTimeout(this.options.timeout);

      // Block unnecessary resources for faster scraping
      if (options.blockResources) {
        await page.setRequestInterception(true);
        page.on('request', (req) => {
          const resourceType = req.resourceType();
          if (['image', 'stylesheet', 'font'].includes(resourceType)) {
            req.abort();
          } else {
            req.continue();
          }
        });
      }

      // Navigate to page
      const response = await page.goto(url, {
        waitUntil: options.waitUntil || 'networkidle2',
        timeout: this.options.timeout
      });

      // Wait for specific selectors if provided
      if (options.waitForSelector) {
        await page.waitForSelector(options.waitForSelector, {
          timeout: 10000
        });
      }

      // Execute custom JavaScript if provided
      if (options.executeScript) {
        await page.evaluate(options.executeScript);
      }

      // Get page content
      const html = await page.content();
      const title = await page.title();
      
      // Get meta information
      const metaData = await page.evaluate(() => {
        const meta = {};
        const metaTags = document.querySelectorAll('meta');
        
        metaTags.forEach(tag => {
          const name = tag.getAttribute('name') || tag.getAttribute('property');
          const content = tag.getAttribute('content');
          if (name && content) {
            meta[name] = content;
          }
        });
        
        return meta;
      });

      // Get structured data
      const structuredData = await this.extractStructuredData(page);

      return {
        url,
        title,
        html,
        metaData,
        structuredData,
        statusCode: response.status(),
        timestamp: new Date().toISOString(),
        method: 'puppeteer'
      };
    } finally {
      await page.close();
    }
  }

  async scrapeWithAxios(url, options = {}) {
    const response = await axios.get(url, {
      timeout: this.options.timeout,
      headers: {
        'User-Agent': this.options.userAgent,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Accept-Encoding': 'gzip, deflate',
        'Connection': 'keep-alive',
        ...options.headers
      }
    });

    const $ = cheerio.load(response.data);
    
    // Extract meta information
    const metaData = {};
    $('meta').each((i, el) => {
      const name = $(el).attr('name') || $(el).attr('property');
      const content = $(el).attr('content');
      if (name && content) {
        metaData[name] = content;
      }
    });

    return {
      url,
      title: $('title').text().trim(),
      html: response.data,
      metaData,
      statusCode: response.status,
      timestamp: new Date().toISOString(),
      method: 'axios',
      $: $ // Provide cheerio instance for further parsing
    };
  }

  async extractStructuredData(page) {
    return await page.evaluate(() => {
      const scripts = document.querySelectorAll('script[type="application/ld+json"]');
      const structuredData = [];
      
      scripts.forEach(script => {
        try {
          const data = JSON.parse(script.textContent);
          structuredData.push(data);
        } catch (e) {
          // Ignore invalid JSON
        }
      });
      
      return structuredData;
    });
  }

  // Extract emails from HTML content
  extractEmails(html) {
    const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
    const emails = html.match(emailRegex) || [];
    
    // Remove duplicates and filter out common false positives
    const filteredEmails = [...new Set(emails)].filter(email => {
      const domain = email.split('@')[1]?.toLowerCase();
      const excludedDomains = [
        'example.com', 'test.com', 'placeholder.com',
        'sentry.io', 'google-analytics.com', 'googletagmanager.com'
      ];
      return !excludedDomains.includes(domain);
    });

    return filteredEmails;
  }

  // Extract phone numbers from HTML content
  extractPhoneNumbers(html) {
    const phoneRegex = /(?:\+?1[-.\s]?)?\(?([0-9]{3})\)?[-.\s]?([0-9]{3})[-.\s]?([0-9]{4})(?:\s?(?:ext|x|extension)\.?\s?(\d+))?/g;
    const phones = [];
    let match;
    
    while ((match = phoneRegex.exec(html)) !== null) {
      const fullMatch = match[0].trim();
      if (fullMatch.length >= 10) {
        phones.push(fullMatch);
      }
    }
    
    return [...new Set(phones)];
  }

  // Extract social media links
  extractSocialLinks(html) {
    const $ = cheerio.load(html);
    const socialLinks = {};
    
    const socialPlatforms = {
      linkedin: /linkedin\.com\/(?:in|company)\//,
      twitter: /twitter\.com\//,
      facebook: /facebook\.com\//,
      instagram: /instagram\.com\//,
      youtube: /youtube\.com\//,
      github: /github\.com\//
    };

    $('a[href]').each((i, el) => {
      const href = $(el).attr('href');
      if (href) {
        Object.entries(socialPlatforms).forEach(([platform, regex]) => {
          if (regex.test(href) && !socialLinks[platform]) {
            socialLinks[platform] = href;
          }
        });
      }
    });

    return socialLinks;
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Clean up HTML content
  cleanHtml(html) {
    const $ = cheerio.load(html);
    
    // Remove script and style tags
    $('script, style, nav, footer, header, .cookie-banner, .popup').remove();
    
    // Remove comments
    $('*').contents().filter(function() {
      return this.nodeType === 8; // Comment node
    }).remove();
    
    return $.html();
  }

  // Get performance metrics
  getMetrics() {
    return {
      queueLength: this.requestQueue.length,
      activeRequests: this.activeRequests,
      maxConcurrent: this.options.maxConcurrent,
      robotsCacheSize: this.robotsCache.size
    };
  }

  // Clear caches
  clearCaches() {
    this.robotsCache.clear();
    logger.info('Scraper caches cleared');
  }
}

module.exports = BaseScraper;
