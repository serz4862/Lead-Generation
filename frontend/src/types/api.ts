// API-specific type definitions

export interface ApiError {
  error: string;
  message: string;
  details?: any;
  timestamp: string;
  request_id?: string;
}

export interface ApiConfig {
  baseURL: string;
  timeout: number;
  retries: number;
  retryDelay: number;
}

export interface RequestInterceptor {
  request: (config: any) => any;
  error: (error: any) => Promise<any>;
}

export interface ResponseInterceptor {
  response: (response: any) => any;
  error: (error: any) => Promise<any>;
}

// API Endpoint Types
export interface LeadSearchRequest {
  query: {
    keywords?: string;
    industry?: string;
    role?: string;
    seniority?: string;
    location?: string;
    company_size?: string;
    technology?: string[];
    funding_stage?: string;
    exclude_domains?: string[];
  };
  limit?: number;
}

export interface LeadSearchResponse {
  search_id: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  estimated_time: number;
  results_preview?: any[];
}

export interface LeadListParams {
  page?: number;
  limit?: number;
  status?: string[];
  tags?: string[];
  search?: string;
  sort_field?: string;
  sort_direction?: 'asc' | 'desc';
}

export interface CampaignCreateRequest {
  name: string;
  type: 'email' | 'linkedin' | 'cold_call';
  template_id: string;
  lead_ids: string[];
  sequence_steps: {
    delay_days: number;
    template_id: string;
    subject?: string;
    content: string;
    channel: 'email' | 'linkedin' | 'sms' | 'whatsapp';
  }[];
}

export interface IntegrationConnectRequest {
  provider: 'clearbit' | 'hunter' | 'sendgrid' | 'twilio' | 'stripe' | 'zapier';
  credentials: Record<string, string>;
  settings?: Record<string, any>;
}

export interface WebhookRegisterRequest {
  url: string;
  events: string[];
  secret?: string;
  active?: boolean;
}

export interface ExportRequest {
  format: 'csv' | 'xlsx' | 'json';
  filters?: {
    status?: string[];
    tags?: string[];
    date_range?: {
      start: string;
      end: string;
    };
  };
  fields?: string[];
}

export interface AnalyticsParams {
  period: 'day' | 'week' | 'month' | 'quarter' | 'year';
  start_date?: string;
  end_date?: string;
  group_by?: string;
}

// Response wrapper types
export type ApiResponseWrapper<T> = {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  timestamp: string;
  request_id?: string;
};

export type PaginatedApiResponse<T> = ApiResponseWrapper<T[]> & {
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
};
