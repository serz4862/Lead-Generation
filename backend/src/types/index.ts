// Core type definitions for LeadForge backend

export interface User {
  id: string;
  email: string;
  password_hash: string;
  first_name: string;
  last_name: string;
  company?: string;
  phone?: string;
  api_key: string;
  subscription_tier: SubscriptionTier;
  subscription_status: SubscriptionStatus;
  email_verified: boolean;
  last_login_at?: Date;
  created_at: Date;
  updated_at: Date;
}

export interface Lead {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  company_id?: string;
  job_title?: string;
  department?: string;
  seniority_level?: string;
  linkedin_url?: string;
  twitter_url?: string;
  confidence_score: number;
  data_sources: string[];
  tags: string[];
  status: LeadStatus;
  created_at: Date;
  updated_at: Date;
}

export interface Company {
  id: string;
  name: string;
  domain?: string;
  industry?: string;
  size?: string;
  location?: string;
  description?: string;
  website?: string;
  founded_year?: number;
  funding_total?: number;
  technology_stack: string[];
  social_profiles: Record<string, string>;
  data_sources: string[];
  confidence_score: number;
  created_at: Date;
  updated_at: Date;
}

export interface SearchJob {
  id: string;
  user_id: string;
  query: SearchQuery;
  status: JobStatus;
  progress: number;
  results_found: number;
  error_message?: string;
  created_at: Date;
  completed_at?: Date;
}

export interface SearchQuery {
  keywords?: string;
  industry?: string;
  role?: string;
  seniority?: string;
  location?: string;
  company_size?: string;
  technology?: string[];
  funding_stage?: string;
  limit?: number;
  exclude_domains?: string[];
}

export interface EnrichmentJob {
  id: string;
  user_id: string;
  lead_id: string;
  enrichment_type: EnrichmentType;
  status: JobStatus;
  data: Record<string, any>;
  confidence_score?: number;
  error_message?: string;
  created_at: Date;
  completed_at?: Date;
}

export interface OutreachCampaign {
  id: string;
  user_id: string;
  name: string;
  type: OutreachType;
  status: CampaignStatus;
  template_id: string;
  sequence_steps: SequenceStep[];
  leads_count: number;
  sent_count: number;
  opened_count: number;
  replied_count: number;
  created_at: Date;
  updated_at: Date;
}

export interface SequenceStep {
  step_number: number;
  delay_days: number;
  template_id: string;
  subject?: string;
  content: string;
  channel: OutreachChannel;
}

export interface SubscriptionUsage {
  id: string;
  user_id: string;
  period_start: Date;
  period_end: Date;
  leads_found: number;
  enrichments_performed: number;
  emails_sent: number;
  api_calls: number;
  created_at: Date;
}

export interface AuditLog {
  id: string;
  user_id?: string;
  action: string;
  resource_type: string;
  resource_id?: string;
  details: Record<string, any>;
  ip_address?: string;
  user_agent?: string;
  created_at: Date;
}

export interface RateLimit {
  id: string;
  user_id: string;
  endpoint: string;
  window_start: Date;
  request_count: number;
}

export interface Integration {
  id: string;
  user_id: string;
  provider: IntegrationProvider;
  credentials: Record<string, string>;
  settings: Record<string, any>;
  status: IntegrationStatus;
  last_sync_at?: Date;
  created_at: Date;
  updated_at: Date;
}

// Enums
export type SubscriptionTier = 'free' | 'starter' | 'pro' | 'scale';
export type SubscriptionStatus = 'active' | 'inactive' | 'cancelled' | 'past_due';
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'converted' | 'disqualified';
export type JobStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled';
export type EnrichmentType = 'email' | 'phone' | 'company' | 'social' | 'verification';
export type OutreachType = 'email' | 'linkedin' | 'cold_call';
export type OutreachChannel = 'email' | 'linkedin' | 'sms' | 'whatsapp';
export type CampaignStatus = 'draft' | 'active' | 'paused' | 'completed' | 'cancelled';
export type IntegrationProvider = 'clearbit' | 'hunter' | 'sendgrid' | 'twilio' | 'stripe' | 'zapier';
export type IntegrationStatus = 'connected' | 'error' | 'disconnected';

// API Request/Response Types
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  timestamp: string;
  request_id?: string;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface AuthRequest extends Express.Request {
  user?: {
    id: string;
    email: string;
    subscription_tier: SubscriptionTier;
    subscription_status: SubscriptionStatus;
    limits: SubscriptionLimits;
  };
}

export interface SubscriptionLimits {
  max_leads_per_month: number;
  max_enrichments_per_month: number;
  max_emails_per_day: number;
  max_api_calls_per_minute: number;
}

// Job Queue Types
export interface JobData {
  id: string;
  type: string;
  data: Record<string, any>;
  user_id: string;
  priority?: number;
  attempts?: number;
  delay?: number;
}

export interface ConnectorResponse {
  success: boolean;
  data?: any;
  error?: string;
  confidence_score?: number;
  rate_limit_hit?: boolean;
  cost?: number;
}

// Database Connection Types
export interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl?: boolean;
  max_connections?: number;
}

// Email Verification Types
export interface EmailVerificationResult {
  email: string;
  is_valid: boolean;
  confidence_score: number;
  checks: {
    syntax: boolean;
    mx_record: boolean;
    smtp_valid: boolean;
    disposable: boolean;
    role_based: boolean;
  };
  provider?: string;
  suggestion?: string;
}

// Webhook Types
export interface WebhookEvent {
  id: string;
  event_type: string;
  data: Record<string, any>;
  timestamp: Date;
  signature?: string;
}

// Export Express types with our custom request
declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        subscription_tier: SubscriptionTier;
        subscription_status: SubscriptionStatus;
        limits: SubscriptionLimits;
      };
    }
  }
}
