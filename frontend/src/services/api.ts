import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { 
  ApiResponse, 
  PaginatedResponse, 
  LoginFormData, 
  RegisterFormData, 
  User, 
  Lead, 
  SearchJob, 
  OutreachCampaign, 
  Integration,
  LeadSearchFormData,
  CampaignFormData,
  IntegrationFormData,
  SubscriptionUsage
} from '../types';

// Base API configuration
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api/v1';

// Create axios instance with proper typing
const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add auth headers
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('leadforge_token');
    const apiKey = localStorage.getItem('leadforge_api_key');

    if (token) {
      config.headers!.Authorization = `Bearer ${token}`;
    }
    if (apiKey) {
      config.headers!['X-API-Key'] = apiKey;
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor for error handling
apiClient.interceptors.response.use(
  (response: AxiosResponse) => {
    return response.data;
  },
  (error) => {
    // Handle common errors
    if (error.response?.status === 401) {
      // Unauthorized - clear tokens and redirect to login
      localStorage.removeItem('leadforge_token');
      localStorage.removeItem('leadforge_api_key');
      window.location.href = '/login';
    }

    return Promise.reject(error);
  }
);

// Auth API
export const authAPI = {
  login: (credentials: LoginFormData): Promise<ApiResponse<{ user: User; token: string; api_key?: string }>> =>
    apiClient.post('/auth/login', credentials),
  
  register: (userData: RegisterFormData): Promise<ApiResponse<{ user: User; token: string; api_key: string }>> =>
    apiClient.post('/auth/register', userData),
  
  getProfile: (): Promise<ApiResponse<{ user: User; usage: SubscriptionUsage; limits: any }>> =>
    apiClient.get('/auth/me'),
  
  updateProfile: (updates: Partial<User>): Promise<ApiResponse<{ user: User }>> =>
    apiClient.put('/auth/me', updates),
  
  regenerateApiKey: (): Promise<ApiResponse<{ api_key: string }>> =>
    apiClient.post('/auth/regenerate-api-key'),
  
  refreshToken: (): Promise<ApiResponse<{ token: string }>> =>
    apiClient.post('/auth/refresh'),

  // Helper to set auth headers
  setAuthHeaders: (token?: string, apiKey?: string): void => {
    if (token) {
      apiClient.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    }
    if (apiKey) {
      apiClient.defaults.headers.common['X-API-Key'] = apiKey;
    }
  },

  // Helper to clear auth headers
  clearAuthHeaders: (): void => {
    delete apiClient.defaults.headers.common['Authorization'];
    delete apiClient.defaults.headers.common['X-API-Key'];
  },
};

// Leads API
export const leadsAPI = {
  getLeads: (params: {
    page?: number;
    limit?: number;
    status?: string[];
    tags?: string[];
    search?: string;
    sort_field?: string;
    sort_direction?: 'asc' | 'desc';
  } = {}): Promise<PaginatedResponse<Lead>> =>
    apiClient.get('/leads', { params }),
  
  getLead: (leadId: string): Promise<ApiResponse<Lead>> =>
    apiClient.get(`/leads/${leadId}`),
  
  createLead: (leadData: Partial<Lead>): Promise<ApiResponse<Lead>> =>
    apiClient.post('/leads', leadData),
  
  updateLead: (leadId: string, updates: Partial<Lead>): Promise<ApiResponse<Lead>> =>
    apiClient.put(`/leads/${leadId}`, updates),
  
  deleteLead: (leadId: string): Promise<ApiResponse<{}>> =>
    apiClient.delete(`/leads/${leadId}`),
  
  bulkUpdateLeads: (leadIds: string[], updates: Partial<Lead>): Promise<ApiResponse<Lead[]>> =>
    apiClient.patch('/leads/bulk', { lead_ids: leadIds, ...updates }),
  
  searchLeads: (searchTerm: string, params: Record<string, any> = {}): Promise<PaginatedResponse<Lead>> =>
    apiClient.get(`/leads/search/${searchTerm}`, { params }),
  
  enrichLead: (leadId: string): Promise<ApiResponse<Lead>> =>
    apiClient.post(`/leads/${leadId}/enrich`),
};

// Lead Search API
export const searchAPI = {
  startSearch: (criteria: { query: LeadSearchFormData; limit?: number }): Promise<ApiResponse<SearchJob>> =>
    apiClient.post('/lead-search', criteria),
  
  getSearchJob: (jobId: string): Promise<ApiResponse<SearchJob>> =>
    apiClient.get(`/lead-search/${jobId}`),
  
  getSearchStatus: (jobId: string): Promise<ApiResponse<SearchJob>> =>
    apiClient.get(`/lead-search/${jobId}/status`),
  
  getSearchResults: (jobId: string): Promise<ApiResponse<Lead[]>> =>
    apiClient.get(`/lead-search/${jobId}/results`),
  
  getSearchJobs: (params: { page?: number; limit?: number; status?: string } = {}): Promise<PaginatedResponse<SearchJob>> =>
    apiClient.get('/lead-search', { params }),
  
  cancelSearch: (jobId: string): Promise<ApiResponse<{}>> =>
    apiClient.delete(`/lead-search/${jobId}`),
  
  retrySearch: (jobId: string): Promise<ApiResponse<SearchJob>> =>
    apiClient.post(`/lead-search/${jobId}/retry`),
};

// Lead Actions API
export const actionsAPI = {
  executeAction: (leadId: string, action: { action_type: string; data?: any }): Promise<ApiResponse<any>> =>
    apiClient.post(`/leads/${leadId}/actions`, action),
  
  getLeadActions: (leadId: string, params: { page?: number; limit?: number } = {}): Promise<PaginatedResponse<any>> =>
    apiClient.get(`/leads/${leadId}/actions`, { params }),
};

// Outreach API
export const outreachAPI = {
  getCampaigns: (params: {
    page?: number;
    limit?: number;
    status?: string[];
    type?: string[];
    search?: string;
  } = {}): Promise<PaginatedResponse<OutreachCampaign>> =>
    apiClient.get('/outreach/campaigns', { params }),
  
  getCampaign: (campaignId: string): Promise<ApiResponse<OutreachCampaign>> =>
    apiClient.get(`/outreach/campaigns/${campaignId}`),
  
  createCampaign: (campaign: CampaignFormData): Promise<ApiResponse<OutreachCampaign>> =>
    apiClient.post('/outreach/campaigns', campaign),
  
  updateCampaign: (campaignId: string, updates: Partial<CampaignFormData>): Promise<ApiResponse<OutreachCampaign>> =>
    apiClient.put(`/outreach/campaigns/${campaignId}`, updates),
  
  deleteCampaign: (campaignId: string): Promise<ApiResponse<{}>> =>
    apiClient.delete(`/outreach/campaigns/${campaignId}`),
  
  startCampaign: (campaignId: string): Promise<ApiResponse<OutreachCampaign>> =>
    apiClient.post(`/outreach/campaigns/${campaignId}/start`),
  
  pauseCampaign: (campaignId: string): Promise<ApiResponse<OutreachCampaign>> =>
    apiClient.post(`/outreach/campaigns/${campaignId}/pause`),
  
  resumeCampaign: (campaignId: string): Promise<ApiResponse<OutreachCampaign>> =>
    apiClient.post(`/outreach/campaigns/${campaignId}/resume`),
  
  getCampaignAnalytics: (campaignId: string): Promise<ApiResponse<any>> =>
    apiClient.get(`/outreach/campaigns/${campaignId}/analytics`),

  // Sequences (legacy)
  getSequences: (): Promise<ApiResponse<any[]>> =>
    apiClient.get('/outreach/sequences'),
  
  getSequence: (sequenceId: string): Promise<ApiResponse<any>> =>
    apiClient.get(`/outreach/sequences/${sequenceId}`),
  
  createSequence: (sequence: any): Promise<ApiResponse<any>> =>
    apiClient.post('/outreach/sequences', sequence),
  
  updateSequence: (sequenceId: string, updates: any): Promise<ApiResponse<any>> =>
    apiClient.put(`/outreach/sequences/${sequenceId}`, updates),
  
  deleteSequence: (sequenceId: string): Promise<ApiResponse<{}>> =>
    apiClient.delete(`/outreach/sequences/${sequenceId}`),
  
  getSequenceAnalytics: (sequenceId: string): Promise<ApiResponse<any>> =>
    apiClient.get(`/outreach/sequences/${sequenceId}/analytics`),
};

// Webhooks API
export const webhooksAPI = {
  registerWebhook: (webhook: { url: string; events: string[]; secret?: string }): Promise<ApiResponse<any>> =>
    apiClient.post('/webhooks/register', webhook),
  
  getWebhooks: (): Promise<ApiResponse<any[]>> =>
    apiClient.get('/webhooks'),
  
  getWebhook: (webhookId: string): Promise<ApiResponse<any>> =>
    apiClient.get(`/webhooks/${webhookId}`),
  
  updateWebhook: (webhookId: string, updates: any): Promise<ApiResponse<any>> =>
    apiClient.put(`/webhooks/${webhookId}`, updates),
  
  deleteWebhook: (webhookId: string): Promise<ApiResponse<{}>> =>
    apiClient.delete(`/webhooks/${webhookId}`),
  
  getDeliveries: (webhookId: string, params: { page?: number; limit?: number } = {}): Promise<PaginatedResponse<any>> =>
    apiClient.get(`/webhooks/${webhookId}/deliveries`, { params }),
};

// Exports API
export const exportsAPI = {
  requestExport: (exportData: {
    format: 'csv' | 'xlsx' | 'json';
    filters?: any;
    fields?: string[];
  }): Promise<ApiResponse<any>> =>
    apiClient.post('/batch/export', exportData),
  
  getExportStatus: (exportId: string): Promise<ApiResponse<any>> =>
    apiClient.get(`/batch/export/${exportId}`),
  
  getExports: (params: { page?: number; limit?: number } = {}): Promise<PaginatedResponse<any>> =>
    apiClient.get('/batch/exports', { params }),
  
  deleteExport: (exportId: string): Promise<ApiResponse<{}>> =>
    apiClient.delete(`/batch/export/${exportId}`),
};

// Integrations API
export const integrationsAPI = {
  connectIntegration: (integration: IntegrationFormData): Promise<ApiResponse<Integration>> =>
    apiClient.post('/integrations/connect', integration),
  
  getIntegrations: (): Promise<ApiResponse<Integration[]>> =>
    apiClient.get('/integrations'),
  
  getIntegration: (integrationId: string): Promise<ApiResponse<Integration>> =>
    apiClient.get(`/integrations/${integrationId}`),
  
  updateIntegration: (integrationId: string, updates: Partial<IntegrationFormData>): Promise<ApiResponse<Integration>> =>
    apiClient.put(`/integrations/${integrationId}`, updates),
  
  disconnectIntegration: (integrationId: string): Promise<ApiResponse<{}>> =>
    apiClient.delete(`/integrations/${integrationId}`),
  
  testIntegration: (integrationId: string): Promise<ApiResponse<{ success: boolean; message?: string }>> =>
    apiClient.post(`/integrations/${integrationId}/test`),
  
  syncIntegration: (integrationId: string): Promise<ApiResponse<Integration>> =>
    apiClient.post(`/integrations/${integrationId}/sync`),
};

// Subscription API
export const subscriptionAPI = {
  getUsage: (): Promise<ApiResponse<SubscriptionUsage>> =>
    apiClient.get('/subscription/usage'),
  
  getDetails: (): Promise<ApiResponse<any>> =>
    apiClient.get('/subscription/details'),
  
  getUsageHistory: (params: { 
    period?: 'day' | 'week' | 'month';
    start_date?: string;
    end_date?: string;
  } = {}): Promise<ApiResponse<any[]>> =>
    apiClient.get('/subscription/usage/history', { params }),
};

// Billing API
export const billingAPI = {
  getSubscription: (): Promise<ApiResponse<any>> =>
    apiClient.get('/billing/subscription'),
  
  updateSubscription: (data: { tier: string }): Promise<ApiResponse<any>> =>
    apiClient.post('/billing/subscription/update', data),
  
  cancelSubscription: (): Promise<ApiResponse<any>> =>
    apiClient.post('/billing/subscription/cancel'),
  
  createPaymentMethod: (data: { payment_method_id: string }): Promise<ApiResponse<any>> =>
    apiClient.post('/billing/payment-method', data),
  
  getInvoices: (params: { page?: number; limit?: number } = {}): Promise<PaginatedResponse<any>> =>
    apiClient.get('/billing/invoices', { params }),
};

// Dashboard API
export const dashboardAPI = {
  getStats: async (): Promise<{
    usage: SubscriptionUsage;
    recentJobs: SearchJob[];
    recentLeads: Lead[];
    totalLeads: number;
  }> => {
    try {
      const [usage, jobs, leads] = await Promise.all([
        subscriptionAPI.getUsage(),
        searchAPI.getSearchJobs({ limit: 5 }),
        leadsAPI.getLeads({ limit: 10, sort_field: 'created_at', sort_direction: 'desc' }),
      ]);

      return {
        usage: usage.data!,
        recentJobs: jobs.data || [],
        recentLeads: leads.data || [],
        totalLeads: leads.pagination?.total || 0,
      };
    } catch (error) {
      throw error;
    }
  },

  getAnalytics: (params: {
    period?: 'day' | 'week' | 'month' | 'quarter' | 'year';
    start_date?: string;
    end_date?: string;
  } = {}): Promise<ApiResponse<any>> =>
    apiClient.get('/analytics/dashboard', { params }),
};

// Export default API object
const api = {
  auth: authAPI,
  leads: leadsAPI,
  search: searchAPI,
  actions: actionsAPI,
  outreach: outreachAPI,
  webhooks: webhooksAPI,
  exports: exportsAPI,
  integrations: integrationsAPI,
  subscription: subscriptionAPI,
  billing: billingAPI,
  dashboard: dashboardAPI,
};

export default apiClient;
export { api };
