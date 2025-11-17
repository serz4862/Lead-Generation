import axios from 'axios';

// Base API configuration
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api/v1';

// Create axios instance
const apiClient = axios.create({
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
      config.headers.Authorization = `Bearer ${token}`;
    }
    if (apiKey) {
      config.headers['X-API-Key'] = apiKey;
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor for error handling
apiClient.interceptors.response.use(
  (response) => {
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
  login: (credentials) => apiClient.post('/auth/login', credentials),
  register: (userData) => apiClient.post('/auth/register', userData),
  getProfile: () => apiClient.get('/auth/me'),
  updateProfile: (updates) => apiClient.put('/auth/me', updates),
  regenerateApiKey: () => apiClient.post('/auth/regenerate-api-key'),
  refreshToken: () => apiClient.post('/auth/refresh'),

  // Helper to set auth headers
  setAuthHeaders: (token, apiKey) => {
    if (token) {
      apiClient.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    }
    if (apiKey) {
      apiClient.defaults.headers.common['X-API-Key'] = apiKey;
    }
  },

  // Helper to clear auth headers
  clearAuthHeaders: () => {
    delete apiClient.defaults.headers.common['Authorization'];
    delete apiClient.defaults.headers.common['X-API-Key'];
  },
};

// Leads API
export const leadsAPI = {
  getLeads: (params = {}) => apiClient.get('/leads', { params }),
  getLead: (leadId) => apiClient.get(`/leads/${leadId}`),
  updateLead: (leadId, updates) => apiClient.put(`/leads/${leadId}`, updates),
  deleteLead: (leadId) => apiClient.delete(`/leads/${leadId}`),
  bulkUpdateLeads: (leadIds, updates) => apiClient.patch('/leads/bulk', { lead_ids: leadIds, updates }),
  searchLeads: (searchTerm, params = {}) => apiClient.get(`/leads/search/${searchTerm}`, { params }),
};

// Lead Search API
export const searchAPI = {
  startSearch: (criteria) => apiClient.post('/lead-search', criteria),
  getSearchJob: (jobId) => apiClient.get(`/lead-search/${jobId}`),
  getSearchJobs: (params = {}) => apiClient.get('/lead-search', { params }),
  cancelSearch: (jobId) => apiClient.delete(`/lead-search/${jobId}`),
};

// Lead Actions API
export const actionsAPI = {
  executeAction: (leadId, action) => apiClient.post(`/leads/${leadId}/actions`, action),
  getLeadActions: (leadId, params = {}) => apiClient.get(`/leads/${leadId}/actions`, { params }),
};

// Outreach API
export const outreachAPI = {
  getSequences: () => apiClient.get('/outreach/sequences'),
  getSequence: (sequenceId) => apiClient.get(`/outreach/sequences/${sequenceId}`),
  createSequence: (sequence) => apiClient.post('/outreach/sequences', sequence),
  updateSequence: (sequenceId, updates) => apiClient.put(`/outreach/sequences/${sequenceId}`, updates),
  deleteSequence: (sequenceId) => apiClient.delete(`/outreach/sequences/${sequenceId}`),
  getSequenceAnalytics: (sequenceId) => apiClient.get(`/outreach/sequences/${sequenceId}/analytics`),
};

// Webhooks API
export const webhooksAPI = {
  registerWebhook: (webhook) => apiClient.post('/webhooks/register', webhook),
  getWebhooks: () => apiClient.get('/webhooks'),
  getWebhook: (webhookId) => apiClient.get(`/webhooks/${webhookId}`),
  updateWebhook: (webhookId, updates) => apiClient.put(`/webhooks/${webhookId}`, updates),
  deleteWebhook: (webhookId) => apiClient.delete(`/webhooks/${webhookId}`),
  getDeliveries: (webhookId, params = {}) => apiClient.get(`/webhooks/${webhookId}/deliveries`, { params }),
};

// Exports API
export const exportsAPI = {
  requestExport: (exportData) => apiClient.post('/batch/export', exportData),
  getExportStatus: (exportId) => apiClient.get(`/batch/export/${exportId}`),
  getExports: (params = {}) => apiClient.get('/batch/exports', { params }),
  deleteExport: (exportId) => apiClient.delete(`/batch/export/${exportId}`),
};

// Integrations API
export const integrationsAPI = {
  connectIntegration: (integration) => apiClient.post('/integrations/connect', integration),
  getIntegrations: () => apiClient.get('/integrations'),
  getIntegration: (integrationId) => apiClient.get(`/integrations/${integrationId}`),
  disconnectIntegration: (integrationId) => apiClient.delete(`/integrations/${integrationId}`),
  testIntegration: (integrationId) => apiClient.post(`/integrations/${integrationId}/test`),
};

// Subscription API
export const subscriptionAPI = {
  getUsage: () => apiClient.get('/subscription/usage'),
  getDetails: () => apiClient.get('/subscription/details'),
  getUsageHistory: (params = {}) => apiClient.get('/subscription/usage/history', { params }),
};

// Dashboard API
export const dashboardAPI = {
  getStats: () => Promise.all([
    subscriptionAPI.getUsage(),
    searchAPI.getSearchJobs({ limit: 5 }),
    leadsAPI.getLeads({ limit: 10, sort: 'created_desc' }),
  ]).then(([usage, jobs, leads]) => ({
    usage,
    recentJobs: jobs.jobs || [],
    recentLeads: leads.leads || [],
    totalLeads: leads.pagination?.total || 0,
  })),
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
  dashboard: dashboardAPI,
};

export default api;
