// Frontend type definitions for LeadForge

export interface User {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  company?: string;
  phone?: string;
  subscription_tier: SubscriptionTier;
  subscription_status: SubscriptionStatus;
  email_verified: boolean;
  last_login_at?: string;
  created_at: string;
}

export interface Lead {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  company_name?: string;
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
  created_at: string;
  updated_at: string;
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
  confidence_score: number;
  created_at: string;
  updated_at: string;
}

export interface SearchJob {
  id: string;
  query: SearchQuery;
  status: JobStatus;
  progress: number;
  results_found: number;
  error_message?: string;
  created_at: string;
  completed_at?: string;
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

export interface OutreachCampaign {
  id: string;
  name: string;
  type: OutreachType;
  status: CampaignStatus;
  template_id: string;
  sequence_steps: SequenceStep[];
  leads_count: number;
  sent_count: number;
  opened_count: number;
  replied_count: number;
  created_at: string;
  updated_at: string;
}

export interface SequenceStep {
  step_number: number;
  delay_days: number;
  template_id: string;
  subject?: string;
  content: string;
  channel: OutreachChannel;
}

export interface Integration {
  id: string;
  provider: IntegrationProvider;
  status: IntegrationStatus;
  settings: Record<string, any>;
  last_sync_at?: string;
  created_at: string;
  updated_at: string;
}

export interface SubscriptionUsage {
  current_period: {
    start: string;
    end: string;
  };
  leads_found: number;
  enrichments_performed: number;
  emails_sent: number;
  api_calls: number;
}

export interface SubscriptionLimits {
  max_leads_per_month: number;
  max_enrichments_per_month: number;
  max_emails_per_day: number;
  max_api_calls_per_minute: number;
}

// Enums
export type SubscriptionTier = 'free' | 'starter' | 'pro' | 'scale';
export type SubscriptionStatus = 'active' | 'inactive' | 'cancelled' | 'past_due';
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'converted' | 'disqualified';
export type JobStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled';
export type OutreachType = 'email' | 'linkedin' | 'cold_call';
export type OutreachChannel = 'email' | 'linkedin' | 'sms' | 'whatsapp';
export type CampaignStatus = 'draft' | 'active' | 'paused' | 'completed' | 'cancelled';
export type IntegrationProvider = 'clearbit' | 'hunter' | 'sendgrid' | 'twilio' | 'stripe' | 'zapier';
export type IntegrationStatus = 'connected' | 'error' | 'disconnected';

// API Response Types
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

export interface AuthResponse extends ApiResponse {
  data: {
    user: User;
    token: string;
    api_key?: string;
  };
}

export interface UserProfileResponse extends ApiResponse {
  data: {
    user: User;
    usage: SubscriptionUsage;
    limits: SubscriptionLimits;
  };
}

// Form Types
export interface LoginFormData {
  email: string;
  password: string;
}

export interface RegisterFormData {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
  company?: string;
}

export interface LeadSearchFormData {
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

export interface ProfileUpdateFormData {
  first_name?: string;
  last_name?: string;
  company?: string;
  phone?: string;
}

// Redux State Types
export interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
}

export interface LeadsState {
  leads: Lead[];
  currentLead: Lead | null;
  isLoading: boolean;
  error: string | null;
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
  filters: {
    status?: LeadStatus[];
    tags?: string[];
    search?: string;
  };
}

export interface SearchState {
  activeSearches: SearchJob[];
  searchResults: Lead[];
  isLoading: boolean;
  error: string | null;
}

export interface CampaignsState {
  campaigns: OutreachCampaign[];
  currentCampaign: OutreachCampaign | null;
  isLoading: boolean;
  error: string | null;
}

export interface IntegrationsState {
  integrations: Integration[];
  isLoading: boolean;
  error: string | null;
}

export interface UIState {
  theme: 'light' | 'dark';
  sidebarOpen: boolean;
  notifications: Notification[];
}

export interface RootState {
  auth: AuthState;
  leads: LeadsState;
  search: SearchState;
  campaigns: CampaignsState;
  integrations: IntegrationsState;
  ui: UIState;
}

// Component Props Types
export interface LayoutProps {
  children: React.ReactNode;
}

export interface ProtectedRouteProps {
  children: React.ReactNode;
}

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  loading?: boolean;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (page: number) => void;
    onPageSizeChange: (pageSize: number) => void;
  };
  onRowClick?: (row: T) => void;
  onSelectionChange?: (selectedRows: T[]) => void;
}

export interface DataTableColumn<T> {
  id: keyof T;
  label: string;
  width?: number;
  sortable?: boolean;
  filterable?: boolean;
  render?: (value: any, row: T) => React.ReactNode;
}

export interface ChartProps {
  data: any[];
  width?: number;
  height?: number;
  title?: string;
}

export interface Notification {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
  duration?: number;
  timestamp: string;
}

// Utility Types
export type SelectOption = {
  value: string;
  label: string;
};

export type SortDirection = 'asc' | 'desc';

export type FilterOperator = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'startsWith' | 'endsWith';

export interface SortConfig {
  field: string;
  direction: SortDirection;
}

export interface FilterConfig {
  field: string;
  operator: FilterOperator;
  value: any;
}

// Hook Return Types
export interface UseApiReturn<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

export interface UseAsyncReturn<T> {
  execute: (...args: any[]) => Promise<T>;
  loading: boolean;
  error: string | null;
  data: T | null;
}

// API Client Types
export interface ApiClientConfig {
  baseURL: string;
  timeout: number;
  headers?: Record<string, string>;
}

export interface RequestConfig {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  url: string;
  data?: any;
  params?: Record<string, any>;
  headers?: Record<string, string>;
}

// Export all types for easy importing
export * from './api';
export * from './forms';
export * from './navigation';
