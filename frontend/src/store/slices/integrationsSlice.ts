import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import { Integration, IntegrationProvider, IntegrationStatus, IntegrationFormData } from '../../types';
import api from '../../services/api';

export interface IntegrationsState {
  integrations: Integration[];
  currentIntegration: Integration | null;
  isLoading: boolean;
  error: string | null;
  availableProviders: {
    provider: IntegrationProvider;
    name: string;
    description: string;
    logo?: string;
    fields: {
      name: string;
      label: string;
      type: 'text' | 'password' | 'email' | 'url';
      required: boolean;
      description?: string;
    }[];
  }[];
}

const initialState: IntegrationsState = {
  integrations: [],
  currentIntegration: null,
  isLoading: false,
  error: null,
  availableProviders: [
    {
      provider: 'clearbit',
      name: 'Clearbit',
      description: 'Company and person enrichment data',
      fields: [
        { name: 'api_key', label: 'API Key', type: 'password', required: true }
      ]
    },
    {
      provider: 'hunter',
      name: 'Hunter.io',
      description: 'Email finder and verification',
      fields: [
        { name: 'api_key', label: 'API Key', type: 'password', required: true }
      ]
    },
    {
      provider: 'sendgrid',
      name: 'SendGrid',
      description: 'Email delivery service',
      fields: [
        { name: 'api_key', label: 'API Key', type: 'password', required: true },
        { name: 'from_email', label: 'From Email', type: 'email', required: true },
        { name: 'from_name', label: 'From Name', type: 'text', required: false }
      ]
    },
    {
      provider: 'twilio',
      name: 'Twilio',
      description: 'SMS and WhatsApp messaging',
      fields: [
        { name: 'account_sid', label: 'Account SID', type: 'text', required: true },
        { name: 'auth_token', label: 'Auth Token', type: 'password', required: true },
        { name: 'phone_number', label: 'Phone Number', type: 'text', required: true }
      ]
    },
    {
      provider: 'stripe',
      name: 'Stripe',
      description: 'Payment processing',
      fields: [
        { name: 'secret_key', label: 'Secret Key', type: 'password', required: true },
        { name: 'publishable_key', label: 'Publishable Key', type: 'text', required: true }
      ]
    },
    {
      provider: 'zapier',
      name: 'Zapier',
      description: 'Workflow automation',
      fields: [
        { name: 'webhook_url', label: 'Webhook URL', type: 'url', required: true }
      ]
    }
  ]
};

// Async thunks
export const fetchIntegrations = createAsyncThunk(
  'integrations/fetchIntegrations',
  async (_, { rejectWithValue }) => {
    try {
      const response = await api.get('/integrations');
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to fetch integrations');
    }
  }
);

export const fetchIntegrationById = createAsyncThunk(
  'integrations/fetchIntegrationById',
  async (integrationId: string, { rejectWithValue }) => {
    try {
      const response = await api.get(`/integrations/${integrationId}`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to fetch integration');
    }
  }
);

export const connectIntegration = createAsyncThunk(
  'integrations/connectIntegration',
  async (integrationData: IntegrationFormData, { rejectWithValue }) => {
    try {
      const response = await api.post('/integrations/connect', integrationData);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to connect integration');
    }
  }
);

export const updateIntegration = createAsyncThunk(
  'integrations/updateIntegration',
  async ({ integrationId, data }: { integrationId: string; data: Partial<IntegrationFormData> }, { rejectWithValue }) => {
    try {
      const response = await api.put(`/integrations/${integrationId}`, data);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to update integration');
    }
  }
);

export const disconnectIntegration = createAsyncThunk(
  'integrations/disconnectIntegration',
  async (integrationId: string, { rejectWithValue }) => {
    try {
      await api.delete(`/integrations/${integrationId}`);
      return integrationId;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to disconnect integration');
    }
  }
);

export const testIntegration = createAsyncThunk(
  'integrations/testIntegration',
  async (integrationId: string, { rejectWithValue }) => {
    try {
      const response = await api.post(`/integrations/${integrationId}/test`);
      return { integrationId, result: response.data.data };
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Integration test failed');
    }
  }
);

export const syncIntegration = createAsyncThunk(
  'integrations/syncIntegration',
  async (integrationId: string, { rejectWithValue }) => {
    try {
      const response = await api.post(`/integrations/${integrationId}/sync`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to sync integration');
    }
  }
);

// Integrations slice
const integrationsSlice = createSlice({
  name: 'integrations',
  initialState,
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
    setCurrentIntegration: (state, action: PayloadAction<Integration | null>) => {
      state.currentIntegration = action.payload;
    },
    updateIntegrationStatus: (state, action: PayloadAction<{ integrationId: string; status: IntegrationStatus }>) => {
      const { integrationId, status } = action.payload;
      
      // Update in integrations list
      const integrationIndex = state.integrations.findIndex(integration => integration.id === integrationId);
      if (integrationIndex !== -1) {
        state.integrations[integrationIndex].status = status;
      }
      
      // Update current integration if it matches
      if (state.currentIntegration?.id === integrationId) {
        state.currentIntegration.status = status;
      }
    },
    updateIntegrationLastSync: (state, action: PayloadAction<{ integrationId: string; lastSyncAt: string }>) => {
      const { integrationId, lastSyncAt } = action.payload;
      
      // Update in integrations list
      const integrationIndex = state.integrations.findIndex(integration => integration.id === integrationId);
      if (integrationIndex !== -1) {
        state.integrations[integrationIndex].last_sync_at = lastSyncAt;
      }
      
      // Update current integration if it matches
      if (state.currentIntegration?.id === integrationId) {
        state.currentIntegration.last_sync_at = lastSyncAt;
      }
    },
    clearIntegrations: (state) => {
      state.integrations = [];
      state.currentIntegration = null;
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    // Fetch Integrations
    builder
      .addCase(fetchIntegrations.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(fetchIntegrations.fulfilled, (state, action) => {
        state.isLoading = false;
        state.integrations = action.payload;
        state.error = null;
      })
      .addCase(fetchIntegrations.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Fetch Integration by ID
    builder
      .addCase(fetchIntegrationById.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(fetchIntegrationById.fulfilled, (state, action) => {
        state.isLoading = false;
        state.currentIntegration = action.payload;
        state.error = null;
      })
      .addCase(fetchIntegrationById.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Connect Integration
    builder
      .addCase(connectIntegration.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(connectIntegration.fulfilled, (state, action) => {
        state.isLoading = false;
        
        // Check if integration already exists (update) or is new (add)
        const existingIndex = state.integrations.findIndex(integration => 
          integration.provider === action.payload.provider
        );
        
        if (existingIndex !== -1) {
          state.integrations[existingIndex] = action.payload;
        } else {
          state.integrations.push(action.payload);
        }
        
        state.currentIntegration = action.payload;
        state.error = null;
      })
      .addCase(connectIntegration.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Update Integration
    builder
      .addCase(updateIntegration.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(updateIntegration.fulfilled, (state, action) => {
        state.isLoading = false;
        const index = state.integrations.findIndex(integration => integration.id === action.payload.id);
        if (index !== -1) {
          state.integrations[index] = action.payload;
        }
        if (state.currentIntegration?.id === action.payload.id) {
          state.currentIntegration = action.payload;
        }
        state.error = null;
      })
      .addCase(updateIntegration.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Disconnect Integration
    builder
      .addCase(disconnectIntegration.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(disconnectIntegration.fulfilled, (state, action) => {
        state.isLoading = false;
        state.integrations = state.integrations.filter(integration => integration.id !== action.payload);
        if (state.currentIntegration?.id === action.payload) {
          state.currentIntegration = null;
        }
        state.error = null;
      })
      .addCase(disconnectIntegration.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Test Integration
    builder
      .addCase(testIntegration.fulfilled, (state, action) => {
        // Integration test completed successfully
        state.error = null;
      })
      .addCase(testIntegration.rejected, (state, action) => {
        state.error = action.payload as string;
      });

    // Sync Integration
    builder
      .addCase(syncIntegration.fulfilled, (state, action) => {
        const index = state.integrations.findIndex(integration => integration.id === action.payload.id);
        if (index !== -1) {
          state.integrations[index] = action.payload;
        }
        if (state.currentIntegration?.id === action.payload.id) {
          state.currentIntegration = action.payload;
        }
        state.error = null;
      })
      .addCase(syncIntegration.rejected, (state, action) => {
        state.error = action.payload as string;
      });
  },
});

export const {
  clearError,
  setCurrentIntegration,
  updateIntegrationStatus,
  updateIntegrationLastSync,
  clearIntegrations,
} = integrationsSlice.actions;

// Selectors
export const selectIntegrations = (state: { integrations: IntegrationsState }) => state.integrations.integrations;
export const selectCurrentIntegration = (state: { integrations: IntegrationsState }) => state.integrations.currentIntegration;
export const selectIntegrationsLoading = (state: { integrations: IntegrationsState }) => state.integrations.isLoading;
export const selectIntegrationsError = (state: { integrations: IntegrationsState }) => state.integrations.error;
export const selectAvailableProviders = (state: { integrations: IntegrationsState }) => state.integrations.availableProviders;

// Derived selectors
export const selectConnectedIntegrations = (state: { integrations: IntegrationsState }) =>
  state.integrations.integrations.filter(integration => integration.status === 'connected');

export const selectDisconnectedIntegrations = (state: { integrations: IntegrationsState }) =>
  state.integrations.integrations.filter(integration => integration.status === 'disconnected');

export const selectIntegrationsByProvider = (provider: IntegrationProvider) => 
  (state: { integrations: IntegrationsState }) =>
    state.integrations.integrations.filter(integration => integration.provider === provider);

export const selectAvailableProviderByName = (provider: IntegrationProvider) =>
  (state: { integrations: IntegrationsState }) =>
    state.integrations.availableProviders.find(p => p.provider === provider);

export default integrationsSlice.reducer;
