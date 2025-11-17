-- LeadForge Database Schema
-- PostgreSQL 14+

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
CREATE EXTENSION IF NOT EXISTS "btree_gin";

-- Users and Authentication
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    company VARCHAR(255),
    phone VARCHAR(50),
    subscription_tier VARCHAR(20) DEFAULT 'free' CHECK (subscription_tier IN ('free', 'starter', 'pro', 'scale')),
    subscription_status VARCHAR(20) DEFAULT 'active' CHECK (subscription_status IN ('active', 'cancelled', 'past_due', 'trialing')),
    stripe_customer_id VARCHAR(100),
    api_key VARCHAR(100) UNIQUE NOT NULL,
    email_verified BOOLEAN DEFAULT FALSE,
    last_login_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Subscription usage tracking
CREATE TABLE subscription_usage (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    period_start TIMESTAMP WITH TIME ZONE NOT NULL,
    period_end TIMESTAMP WITH TIME ZONE NOT NULL,
    leads_found INTEGER DEFAULT 0,
    enrichments_performed INTEGER DEFAULT 0,
    emails_sent INTEGER DEFAULT 0,
    api_calls INTEGER DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(user_id, period_start)
);

-- Companies (enriched data about companies)
CREATE TABLE companies (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    domain VARCHAR(255) UNIQUE,
    industry VARCHAR(100),
    size_category VARCHAR(50) CHECK (size_category IN ('startup', 'small', 'medium', 'large', 'enterprise')),
    employee_count INTEGER,
    revenue_estimate BIGINT,
    funding_stage VARCHAR(50),
    description TEXT,
    headquarters_location VARCHAR(255),
    founded_year INTEGER,
    linkedin_url VARCHAR(500),
    website_url VARCHAR(500),
    logo_url VARCHAR(500),
    technologies JSONB,
    intent_signals JSONB,
    enrichment_data JSONB,
    confidence_score DECIMAL(3,2) CHECK (confidence_score >= 0 AND confidence_score <= 1),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Search jobs for async processing
CREATE TABLE search_jobs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(20) DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
    progress DECIMAL(3,2) DEFAULT 0 CHECK (progress >= 0 AND progress <= 1),
    search_criteria JSONB NOT NULL,
    results_count INTEGER DEFAULT 0,
    enriched_count INTEGER DEFAULT 0,
    verified_count INTEGER DEFAULT 0,
    skipped_count INTEGER DEFAULT 0,
    error_count INTEGER DEFAULT 0,
    errors JSONB,
    estimated_completion_time TIMESTAMP WITH TIME ZONE,
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Leads (main entity)
CREATE TABLE leads (
    id VARCHAR(50) PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    search_job_id UUID REFERENCES search_jobs(id) ON DELETE SET NULL,
    company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
    
    -- Personal information
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    full_name VARCHAR(200) NOT NULL,
    title VARCHAR(200),
    department VARCHAR(100),
    seniority_level VARCHAR(50),
    
    -- Contact information
    email VARCHAR(255),
    email_confidence DECIMAL(3,2) CHECK (email_confidence >= 0 AND email_confidence <= 1),
    phone VARCHAR(50),
    phone_verified BOOLEAN DEFAULT FALSE,
    linkedin_url VARCHAR(500),
    
    -- Company information (denormalized for performance)
    company VARCHAR(255) NOT NULL,
    company_domain VARCHAR(255),
    company_size INTEGER,
    revenue_estimate BIGINT,
    industry VARCHAR(100),
    
    -- Location
    location VARCHAR(255),
    country VARCHAR(100),
    city VARCHAR(100),
    
    -- Metadata
    tags TEXT[],
    intent_signals JSONB,
    confidence_score DECIMAL(3,2) NOT NULL CHECK (confidence_score >= 0 AND confidence_score <= 1),
    notes TEXT,
    
    -- Data provenance
    source_url VARCHAR(1000),
    crawl_timestamp TIMESTAMP WITH TIME ZONE,
    provenance JSONB NOT NULL,
    
    -- Contact tracking
    contact_status VARCHAR(20) DEFAULT 'new' CHECK (contact_status IN ('new', 'contacted', 'replied', 'interested', 'qualified', 'unqualified', 'do_not_contact')),
    last_contacted_at TIMESTAMP WITH TIME ZONE,
    
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Outreach sequences
CREATE TABLE outreach_sequences (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    vertical VARCHAR(100),
    active BOOLEAN DEFAULT TRUE,
    steps JSONB NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Lead actions and outreach tracking
CREATE TABLE lead_actions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    lead_id VARCHAR(50) REFERENCES leads(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    sequence_id UUID REFERENCES outreach_sequences(id) ON DELETE SET NULL,
    action_type VARCHAR(50) NOT NULL CHECK (action_type IN ('send-email', 'send-linkedin', 'send-sms', 'send-whatsapp', 'add-note', 'book-meeting', 'mark-contacted')),
    status VARCHAR(20) DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'cancelled')),
    channel VARCHAR(20) CHECK (channel IN ('email', 'linkedin', 'sms', 'whatsapp', 'phone', 'meeting')),
    
    -- Message content
    subject VARCHAR(500),
    body TEXT,
    personalization_data JSONB,
    
    -- Scheduling
    scheduled_at TIMESTAMP WITH TIME ZONE,
    sent_at TIMESTAMP WITH TIME ZONE,
    
    -- Tracking
    delivery_status VARCHAR(20) CHECK (delivery_status IN ('delivered', 'bounced', 'spam', 'failed')),
    opened_at TIMESTAMP WITH TIME ZONE,
    clicked_at TIMESTAMP WITH TIME ZONE,
    replied_at TIMESTAMP WITH TIME ZONE,
    
    -- Provider tracking IDs
    external_id VARCHAR(255),
    external_data JSONB,
    
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Data exports
CREATE TABLE exports (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(20) DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'expired')),
    format VARCHAR(10) DEFAULT 'csv' CHECK (format IN ('csv', 'xlsx', 'json')),
    filters JSONB,
    record_count INTEGER,
    file_url VARCHAR(1000),
    filename VARCHAR(255),
    expires_at TIMESTAMP WITH TIME ZONE DEFAULT (NOW() + INTERVAL '7 days'),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    completed_at TIMESTAMP WITH TIME ZONE
);

-- Webhooks
CREATE TABLE webhooks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    url VARCHAR(1000) NOT NULL,
    events TEXT[] NOT NULL,
    secret VARCHAR(255) NOT NULL,
    active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_triggered_at TIMESTAMP WITH TIME ZONE
);

-- Webhook delivery logs
CREATE TABLE webhook_deliveries (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    webhook_id UUID REFERENCES webhooks(id) ON DELETE CASCADE,
    event_type VARCHAR(50) NOT NULL,
    payload JSONB NOT NULL,
    response_status INTEGER,
    response_body TEXT,
    delivered_at TIMESTAMP WITH TIME ZONE,
    attempts INTEGER DEFAULT 1,
    next_attempt_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Integrations (OAuth tokens and API keys for external services)
CREATE TABLE integrations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    provider VARCHAR(50) NOT NULL CHECK (provider IN ('google', 'linkedin', 'microsoft', 'clearbit', 'hunter', 'sendgrid', 'twilio')),
    auth_type VARCHAR(20) NOT NULL CHECK (auth_type IN ('oauth2', 'api_key')),
    credentials JSONB NOT NULL, -- encrypted
    status VARCHAR(20) DEFAULT 'connected' CHECK (status IN ('connected', 'disconnected', 'error', 'expired')),
    scopes TEXT[],
    expires_at TIMESTAMP WITH TIME ZONE,
    last_used_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(user_id, provider)
);

-- Connector usage logs for rate limiting and debugging
CREATE TABLE connector_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    connector_name VARCHAR(50) NOT NULL,
    action VARCHAR(100) NOT NULL,
    success BOOLEAN NOT NULL,
    latency_ms INTEGER,
    error_message TEXT,
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Audit logs for compliance (GDPR, etc.)
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(255) NOT NULL,
    action VARCHAR(50) NOT NULL,
    changes JSONB,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Rate limiting tracking
CREATE TABLE rate_limits (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    endpoint VARCHAR(255) NOT NULL,
    window_start TIMESTAMP WITH TIME ZONE NOT NULL,
    request_count INTEGER DEFAULT 1,
    UNIQUE(user_id, endpoint, window_start)
);

-- Email verification results
CREATE TABLE email_verifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) NOT NULL,
    syntax_valid BOOLEAN,
    mx_record_valid BOOLEAN,
    smtp_valid BOOLEAN,
    deliverability_score DECIMAL(3,2),
    risk_level VARCHAR(20) CHECK (risk_level IN ('low', 'medium', 'high')),
    provider VARCHAR(100),
    disposable BOOLEAN DEFAULT FALSE,
    catch_all BOOLEAN DEFAULT FALSE,
    verified_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    expires_at TIMESTAMP WITH TIME ZONE DEFAULT (NOW() + INTERVAL '30 days'),
    UNIQUE(email)
);

-- Create indexes for performance
CREATE INDEX idx_users_api_key ON users(api_key);
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_subscription_tier ON users(subscription_tier);

CREATE INDEX idx_leads_user_id ON leads(user_id);
CREATE INDEX idx_leads_company ON leads(company);
CREATE INDEX idx_leads_email ON leads(email);
CREATE INDEX idx_leads_confidence_score ON leads(confidence_score);
CREATE INDEX idx_leads_created_at ON leads(created_at);
CREATE INDEX idx_leads_contact_status ON leads(contact_status);
CREATE INDEX idx_leads_tags ON leads USING GIN(tags);
CREATE INDEX idx_leads_search_trgm ON leads USING GIN((full_name || ' ' || company) gin_trgm_ops);

CREATE INDEX idx_companies_domain ON companies(domain);
CREATE INDEX idx_companies_industry ON companies(industry);
CREATE INDEX idx_companies_size_category ON companies(size_category);

CREATE INDEX idx_search_jobs_user_id ON search_jobs(user_id);
CREATE INDEX idx_search_jobs_status ON search_jobs(status);
CREATE INDEX idx_search_jobs_created_at ON search_jobs(created_at);

CREATE INDEX idx_lead_actions_lead_id ON lead_actions(lead_id);
CREATE INDEX idx_lead_actions_user_id ON lead_actions(user_id);
CREATE INDEX idx_lead_actions_status ON lead_actions(status);
CREATE INDEX idx_lead_actions_scheduled_at ON lead_actions(scheduled_at);

CREATE INDEX idx_webhook_deliveries_webhook_id ON webhook_deliveries(webhook_id);
CREATE INDEX idx_webhook_deliveries_next_attempt_at ON webhook_deliveries(next_attempt_at);

CREATE INDEX idx_connector_logs_user_id ON connector_logs(user_id);
CREATE INDEX idx_connector_logs_connector_name ON connector_logs(connector_name);
CREATE INDEX idx_connector_logs_created_at ON connector_logs(created_at);

CREATE INDEX idx_audit_logs_user_id ON audit_logs(user_id);
CREATE INDEX idx_audit_logs_entity_type_id ON audit_logs(entity_type, entity_id);
CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at);

CREATE INDEX idx_email_verifications_email ON email_verifications(email);
CREATE INDEX idx_email_verifications_expires_at ON email_verifications(expires_at);

-- Create updated_at trigger function
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Add triggers for updated_at
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_companies_updated_at BEFORE UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_leads_updated_at BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_outreach_sequences_updated_at BEFORE UPDATE ON outreach_sequences FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_lead_actions_updated_at BEFORE UPDATE ON lead_actions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_integrations_updated_at BEFORE UPDATE ON integrations FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Seed data for outreach sequences
INSERT INTO outreach_sequences (id, user_id, name, description, vertical, steps) VALUES
('550e8400-e29b-41d4-a716-446655440001', null, 'SaaS 5-Step Email Sequence', 'Proven sequence for SaaS prospects', 'SaaS', '[
  {
    "step_number": 1,
    "delay_hours": 0,
    "channel": "email",
    "template": {
      "subject": "Quick question, {first_name}",
      "body": "Hi {first_name},\n\nI noticed {relevant_event} at {company}. We help {company_type} reduce {pain_point} by up to 40%.\n\nCan I share a 10-minute plan specific to {company}?\n\nBest,\n{sender_name}",
      "cta": "Worth a quick chat?"
    }
  },
  {
    "step_number": 2,
    "delay_hours": 72,
    "channel": "email",
    "template": {
      "subject": "Case study: {similar_company}",
      "body": "Hi {first_name},\n\nI shared how {similar_company} (similar size to {company}) reduced their {pain_point} by 40% in just 3 months.\n\nThe case study shows exactly how they did it.\n\nWould you like me to send it over?\n\n{sender_name}",
      "cta": "See the case study"
    }
  },
  {
    "step_number": 3,
    "delay_hours": 120,
    "channel": "email",
    "template": {
      "subject": "15 min call?",
      "body": "Hi {first_name},\n\nQuick question - what''s your biggest challenge with {pain_point} right now?\n\nI have 15 minutes free this week if you''d like to discuss how {company} could benefit from our approach.\n\n{calendar_link}\n\n{sender_name}",
      "cta": "Book 15 minutes"
    }
  }
]'::jsonb),
('550e8400-e29b-41d4-a716-446655440002', null, 'B2B Services Outreach', 'For professional services companies', 'Professional Services', '[
  {
    "step_number": 1,
    "delay_hours": 0,
    "channel": "linkedin",
    "template": {
      "subject": "Connection request",
      "body": "Hi {first_name}, I help {company_type} companies like {company} with {service_area}. Would love to connect!",
      "cta": "Connect"
    }
  },
  {
    "step_number": 2,
    "delay_hours": 48,
    "channel": "email",
    "template": {
      "subject": "Following up from LinkedIn",
      "body": "Hi {first_name},\n\nI sent you a LinkedIn connection request earlier. I specialize in helping {company_type} companies optimize their {service_area}.\n\nI''d love to share some insights that could help {company}.\n\nBest,\n{sender_name}",
      "cta": "Quick 10 min call?"
    }
  }
]'::jsonb);
