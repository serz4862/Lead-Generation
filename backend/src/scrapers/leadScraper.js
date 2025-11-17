const BaseScraper = require('./base');
const cheerio = require('cheerio');
const logger = require('../utils/logger');
const { URL } = require('url');

/**
 * Lead Scraper
 * Specialized scraper for extracting lead information from company websites
 */
class LeadScraper extends BaseScraper {
  constructor(options = {}) {
    super({
      ...options,
      blockResources: true, // Block images/CSS for faster scraping
      waitUntil: 'networkidle2'
    });

    this.leadSelectors = {
      names: [
        '[data-name]',
        '.name',
        '.person-name',
        '.employee-name',
        '.team-member-name',
        '.staff-name',
        'h3:contains("CEO")',
        'h3:contains("CTO")',
        'h3:contains("Founder")',
        '.leadership h3',
        '.team h3',
        '.about-team h3'
      ],
      titles: [
        '[data-title]',
        '.title',
        '.job-title',
        '.position',
        '.role',
        '.designation'
      ],
      emails: [
        'a[href^="mailto:"]',
        '[data-email]',
        '.email'
      ],
      phones: [
        'a[href^="tel:"]',
        '[data-phone]',
        '.phone',
        '.telephone'
      ]
    };

    this.commonPages = [
      '/team',
      '/about',
      '/about-us',
      '/leadership',
      '/staff',
      '/people',
      '/management',
      '/founders',
      '/executives',
      '/contact',
      '/contact-us'
    ];

    this.titleKeywords = [
      'ceo', 'chief executive officer',
      'cto', 'chief technology officer',
      'cfo', 'chief financial officer',
      'cmo', 'chief marketing officer',
      'founder', 'co-founder',
      'president', 'vice president', 'vp',
      'director', 'head of', 'lead',
      'manager', 'senior manager',
      'engineer', 'developer', 'architect'
    ];
  }

  async scrapeCompanyLeads(domain, options = {}) {
    const results = {
      domain,
      leads: [],
      pages_scraped: [],
      errors: [],
      timestamp: new Date().toISOString()
    };

    try {
      const baseUrl = this.normalizeUrl(domain);
      
      // Get list of pages to scrape
      const pagesToScrape = await this.discoverPages(baseUrl, options);
      
      logger.info(`Discovered ${pagesToScrape.length} pages to scrape for ${domain}`);

      // Scrape each page
      for (const pageUrl of pagesToScrape) {
        try {
          const pageData = await this.scrapeUrl(pageUrl, {
            waitForSelector: 'body',
            blockResources: true
          });

          const pageLeads = this.extractLeadsFromPage(pageData, pageUrl);
          results.leads.push(...pageLeads);
          results.pages_scraped.push({
            url: pageUrl,
            leads_found: pageLeads.length,
            status: 'success'
          });

          logger.info(`Scraped ${pageUrl}: found ${pageLeads.length} leads`);
        } catch (error) {
          logger.error(`Failed to scrape ${pageUrl}:`, error);
          results.errors.push({
            url: pageUrl,
            error: error.message
          });
          results.pages_scraped.push({
            url: pageUrl,
            status: 'error',
            error: error.message
          });
        }
      }

      // Deduplicate and enrich leads
      results.leads = this.deduplicateLeads(results.leads);
      results.leads = await this.enrichLeads(results.leads, baseUrl);

      logger.info(`Lead scraping completed for ${domain}: ${results.leads.length} unique leads found`);

      return results;
    } catch (error) {
      logger.error(`Lead scraping failed for ${domain}:`, error);
      results.errors.push({
        type: 'general',
        error: error.message
      });
      return results;
    }
  }

  async discoverPages(baseUrl, options = {}) {
    const pagesToScrape = [];
    const maxPages = options.maxPages || 10;

    // Add common team/about pages
    for (const path of this.commonPages) {
      const pageUrl = new URL(path, baseUrl).href;
      
      // Check if page exists
      try {
        const testData = await this.scrapeUrl(pageUrl, { method: 'axios' });
        if (testData.statusCode === 200) {
          pagesToScrape.push(pageUrl);
        }
      } catch (error) {
        // Page doesn't exist or is not accessible
        logger.debug(`Page not accessible: ${pageUrl}`);
      }

      if (pagesToScrape.length >= maxPages) break;
    }

    // If no specific pages found, try the homepage
    if (pagesToScrape.length === 0) {
      pagesToScrape.push(baseUrl);
    }

    // Try to discover additional pages from sitemap or homepage links
    if (pagesToScrape.length < maxPages) {
      try {
        const additionalPages = await this.discoverFromHomepage(baseUrl, maxPages - pagesToScrape.length);
        pagesToScrape.push(...additionalPages);
      } catch (error) {
        logger.debug('Could not discover additional pages from homepage');
      }
    }

    return pagesToScrape.slice(0, maxPages);
  }

  async discoverFromHomepage(baseUrl, maxAdditional = 5) {
    const additionalPages = [];

    try {
      const homepageData = await this.scrapeUrl(baseUrl, { method: 'axios' });
      const $ = homepageData.$;

      // Look for navigation links that might contain team info
      const teamLinkSelectors = [
        'a[href*="team"]',
        'a[href*="about"]',
        'a[href*="leadership"]',
        'a[href*="staff"]',
        'a[href*="people"]',
        'a:contains("Team")',
        'a:contains("About")',
        'a:contains("Leadership")',
        'a:contains("Our Team")'
      ];

      const foundLinks = new Set();

      teamLinkSelectors.forEach(selector => {
        $(selector).each((i, el) => {
          const href = $(el).attr('href');
          if (href && foundLinks.size < maxAdditional) {
            const fullUrl = new URL(href, baseUrl).href;
            if (fullUrl.startsWith(baseUrl)) {
              foundLinks.add(fullUrl);
            }
          }
        });
      });

      additionalPages.push(...Array.from(foundLinks));
    } catch (error) {
      logger.debug('Failed to discover pages from homepage:', error.message);
    }

    return additionalPages;
  }

  extractLeadsFromPage(pageData, pageUrl) {
    const leads = [];
    const $ = pageData.$ || cheerio.load(pageData.html);

    // Strategy 1: Look for structured team sections
    const teamSections = this.findTeamSections($);
    
    teamSections.forEach(section => {
      const sectionLeads = this.extractLeadsFromSection($, section);
      leads.push(...sectionLeads);
    });

    // Strategy 2: Look for individual team member cards
    const teamCards = this.findTeamCards($);
    
    teamCards.forEach(card => {
      const lead = this.extractLeadFromCard($, card);
      if (lead) {
        leads.push(lead);
      }
    });

    // Strategy 3: Extract from structured data (JSON-LD)
    if (pageData.structuredData) {
      const structuredLeads = this.extractLeadsFromStructuredData(pageData.structuredData);
      leads.push(...structuredLeads);
    }

    // Strategy 4: General email/contact extraction
    const contactLeads = this.extractContactInfo($, pageData.html);
    leads.push(...contactLeads);

    // Add metadata to all leads
    leads.forEach(lead => {
      lead.source_url = pageUrl;
      lead.crawl_timestamp = new Date().toISOString();
      lead.extraction_method = lead.extraction_method || 'general';
      lead.confidence_score = this.calculateLeadConfidence(lead);
    });

    return leads.filter(lead => this.isValidLead(lead));
  }

  findTeamSections($) {
    const teamSelectors = [
      '.team-section',
      '.about-team',
      '.leadership-team',
      '.our-team',
      '.staff-section',
      '.team-members',
      '#team',
      '#about-team',
      '#leadership',
      '[class*="team"]',
      '[id*="team"]'
    ];

    const sections = [];
    
    teamSelectors.forEach(selector => {
      $(selector).each((i, el) => {
        sections.push(el);
      });
    });

    return sections;
  }

  findTeamCards($) {
    const cardSelectors = [
      '.team-member',
      '.staff-member',
      '.person-card',
      '.employee-card',
      '.bio-card',
      '.team-card',
      '[class*="member"]',
      '[class*="person"]',
      '[class*="employee"]'
    ];

    const cards = [];
    
    cardSelectors.forEach(selector => {
      $(selector).each((i, el) => {
        cards.push(el);
      });
    });

    return cards;
  }

  extractLeadsFromSection($, section) {
    const leads = [];
    const $section = $(section);

    // Look for people within this section
    const personElements = $section.find('h1, h2, h3, h4, h5, h6, .name, .person-name');
    
    personElements.each((i, el) => {
      const $el = $(el);
      const text = $el.text().trim();
      
      if (this.looksLikePersonName(text)) {
        const lead = {
          full_name: text,
          extraction_method: 'team_section'
        };

        // Look for title near the name
        const title = this.findNearbyTitle($, $el);
        if (title) {
          lead.title = title;
        }

        // Look for email near the name
        const email = this.findNearbyEmail($, $el);
        if (email) {
          lead.email = email;
        }

        // Look for phone near the name
        const phone = this.findNearbyPhone($, $el);
        if (phone) {
          lead.phone = phone;
        }

        leads.push(lead);
      }
    });

    return leads;
  }

  extractLeadFromCard($, card) {
    const $card = $(card);
    const lead = {
      extraction_method: 'team_card'
    };

    // Extract name
    const nameSelectors = ['h1', 'h2', 'h3', 'h4', '.name', '.person-name', '.employee-name'];
    for (const selector of nameSelectors) {
      const nameEl = $card.find(selector).first();
      if (nameEl.length) {
        const name = nameEl.text().trim();
        if (this.looksLikePersonName(name)) {
          lead.full_name = name;
          const nameParts = this.parsePersonName(name);
          lead.first_name = nameParts.first;
          lead.last_name = nameParts.last;
          break;
        }
      }
    }

    if (!lead.full_name) return null;

    // Extract title
    const titleSelectors = ['.title', '.job-title', '.position', '.role', 'p', '.description'];
    for (const selector of titleSelectors) {
      const titleEl = $card.find(selector).first();
      if (titleEl.length) {
        const title = titleEl.text().trim();
        if (this.looksLikeJobTitle(title) && title !== lead.full_name) {
          lead.title = title;
          break;
        }
      }
    }

    // Extract email
    const emailEl = $card.find('a[href^="mailto:"]').first();
    if (emailEl.length) {
      lead.email = emailEl.attr('href').replace('mailto:', '');
    }

    // Extract phone
    const phoneEl = $card.find('a[href^="tel:"]').first();
    if (phoneEl.length) {
      lead.phone = phoneEl.attr('href').replace('tel:', '');
    }

    // Extract LinkedIn
    const linkedinEl = $card.find('a[href*="linkedin.com"]').first();
    if (linkedinEl.length) {
      lead.linkedin_url = linkedinEl.attr('href');
    }

    return lead;
  }

  extractLeadsFromStructuredData(structuredData) {
    const leads = [];

    structuredData.forEach(data => {
      if (data['@type'] === 'Person' || (Array.isArray(data['@type']) && data['@type'].includes('Person'))) {
        const lead = {
          extraction_method: 'structured_data'
        };

        if (data.name) {
          lead.full_name = data.name;
          const nameParts = this.parsePersonName(data.name);
          lead.first_name = nameParts.first;
          lead.last_name = nameParts.last;
        }

        if (data.jobTitle) {
          lead.title = data.jobTitle;
        }

        if (data.email) {
          lead.email = data.email;
        }

        if (data.telephone) {
          lead.phone = data.telephone;
        }

        if (data.sameAs) {
          const sameAs = Array.isArray(data.sameAs) ? data.sameAs : [data.sameAs];
          sameAs.forEach(url => {
            if (url.includes('linkedin.com')) {
              lead.linkedin_url = url;
            } else if (url.includes('twitter.com')) {
              lead.twitter_url = url;
            }
          });
        }

        if (lead.full_name) {
          leads.push(lead);
        }
      }
    });

    return leads;
  }

  extractContactInfo($, html) {
    const leads = [];

    // Extract standalone emails with context
    const emails = this.extractEmails(html);
    
    emails.forEach(email => {
      // Try to find context around the email
      const emailContext = this.findEmailContext($, email);
      
      if (emailContext.name || emailContext.title) {
        const lead = {
          email,
          extraction_method: 'contact_info',
          ...emailContext
        };
        leads.push(lead);
      }
    });

    return leads;
  }

  findEmailContext($, email) {
    const context = {};
    
    // Find the element containing this email
    const emailEl = $(`a[href="mailto:${email}"], :contains("${email}")`).first();
    
    if (emailEl.length) {
      // Look for name/title in nearby text
      const nearbyText = emailEl.parent().text() + ' ' + emailEl.prev().text() + ' ' + emailEl.next().text();
      
      // Try to extract name from nearby text
      const nameMatch = nearbyText.match(/([A-Z][a-z]+ [A-Z][a-z]+)/);
      if (nameMatch) {
        context.full_name = nameMatch[1];
        const nameParts = this.parsePersonName(nameMatch[1]);
        context.first_name = nameParts.first;
        context.last_name = nameParts.last;
      }

      // Try to extract title
      const titleMatch = this.extractTitleFromText(nearbyText);
      if (titleMatch) {
        context.title = titleMatch;
      }
    }

    return context;
  }

  findNearbyTitle($, nameEl) {
    // Look in siblings and nearby elements
    const candidates = [
      nameEl.next(),
      nameEl.prev(),
      nameEl.parent().next(),
      nameEl.parent().prev()
    ];

    for (const candidate of candidates) {
      if (candidate.length) {
        const text = candidate.text().trim();
        if (this.looksLikeJobTitle(text)) {
          return text;
        }
      }
    }

    return null;
  }

  findNearbyEmail($, nameEl) {
    const nearbyEl = nameEl.parent();
    const emailEl = nearbyEl.find('a[href^="mailto:"]').first();
    
    if (emailEl.length) {
      return emailEl.attr('href').replace('mailto:', '');
    }

    return null;
  }

  findNearbyPhone($, nameEl) {
    const nearbyEl = nameEl.parent();
    const phoneEl = nearbyEl.find('a[href^="tel:"]').first();
    
    if (phoneEl.length) {
      return phoneEl.attr('href').replace('tel:', '');
    }

    return null;
  }

  looksLikePersonName(text) {
    if (!text || text.length < 3 || text.length > 50) return false;
    
    // Check for common name patterns
    const namePattern = /^[A-Z][a-z]+([ -][A-Z][a-z]+)+$/;
    if (namePattern.test(text)) return true;
    
    // Check for first + last name
    const parts = text.split(/\s+/);
    if (parts.length >= 2 && parts.length <= 4) {
      return parts.every(part => 
        /^[A-Z][a-z]+$/.test(part) && part.length >= 2
      );
    }

    return false;
  }

  looksLikeJobTitle(text) {
    if (!text || text.length < 3 || text.length > 100) return false;
    
    const lowerText = text.toLowerCase();
    
    // Check against known title keywords
    return this.titleKeywords.some(keyword => 
      lowerText.includes(keyword)
    );
  }

  extractTitleFromText(text) {
    const lowerText = text.toLowerCase();
    
    for (const keyword of this.titleKeywords) {
      if (lowerText.includes(keyword)) {
        // Extract the sentence containing the keyword
        const sentences = text.split(/[.!?]/)
        for (const sentence of sentences) {
          if (sentence.toLowerCase().includes(keyword)) {
            return sentence.trim();
          }
        }
      }
    }

    return null;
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

  deduplicateLeads(leads) {
    const seen = new Set();
    const deduplicated = [];

    leads.forEach(lead => {
      const key = this.generateLeadKey(lead);
      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(lead);
      }
    });

    return deduplicated;
  }

  generateLeadKey(lead) {
    if (lead.email) {
      return `email:${lead.email.toLowerCase()}`;
    } else if (lead.full_name) {
      return `name:${lead.full_name.toLowerCase()}`;
    } else {
      return `random:${Math.random()}`;
    }
  }

  async enrichLeads(leads, baseUrl) {
    return leads.map(lead => {
      // Generate unique ID
      lead.id = `scraped_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      // Add company information from base URL
      const domain = new URL(baseUrl).hostname.replace('www.', '');
      lead.company_domain = domain;
      
      // Try to infer company name from domain
      if (!lead.company) {
        lead.company = this.inferCompanyName(domain);
      }

      // Add provenance information
      lead.provenance = {
        connectors: ['web_scraper'],
        connector_logs: [{
          name: 'web_scraper',
          timestamp: new Date().toISOString(),
          success: true
        }]
      };

      return lead;
    });
  }

  inferCompanyName(domain) {
    // Remove TLD and common prefixes
    let name = domain.replace(/\.(com|org|net|io|co|ai)$/, '');
    name = name.replace(/^(www\.|app\.|api\.)/, '');
    
    // Convert to title case
    name = name.split(/[-_.]/)
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
    
    return name;
  }

  calculateLeadConfidence(lead) {
    let confidence = 0.3; // Base confidence
    
    if (lead.full_name) confidence += 0.2;
    if (lead.email && this.validateEmail(lead.email)) confidence += 0.3;
    if (lead.title) confidence += 0.1;
    if (lead.phone) confidence += 0.05;
    if (lead.linkedin_url) confidence += 0.05;
    
    // Boost confidence based on extraction method
    switch (lead.extraction_method) {
      case 'structured_data':
        confidence += 0.1;
        break;
      case 'team_card':
        confidence += 0.05;
        break;
    }

    return Math.min(1.0, confidence);
  }

  isValidLead(lead) {
    // Must have at least a name or email
    if (!lead.full_name && !lead.email) return false;
    
    // Email must be valid if present
    if (lead.email && !this.validateEmail(lead.email)) return false;
    
    // Name must look reasonable if present
    if (lead.full_name && !this.looksLikePersonName(lead.full_name)) return false;
    
    return true;
  }

  validateEmail(email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  normalizeUrl(url) {
    if (!url.startsWith('http')) {
      url = 'https://' + url;
    }
    return url;
  }
}

module.exports = LeadScraper;
