import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import { OutreachCampaign, CampaignStatus, CampaignFormData } from '../../types';
import api from '../../services/api';

export interface CampaignsState {
  campaigns: OutreachCampaign[];
  currentCampaign: OutreachCampaign | null;
  isLoading: boolean;
  error: string | null;
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
  filters: {
    status?: CampaignStatus[];
    type?: string[];
    search?: string;
  };
}

const initialState: CampaignsState = {
  campaigns: [],
  currentCampaign: null,
  isLoading: false,
  error: null,
  pagination: {
    page: 1,
    limit: 25,
    total: 0,
    pages: 0,
  },
  filters: {},
};

// Async thunks
export const fetchCampaigns = createAsyncThunk(
  'campaigns/fetchCampaigns',
  async (params?: {
    page?: number;
    limit?: number;
    status?: CampaignStatus[];
    type?: string[];
    search?: string;
  }, { rejectWithValue }) => {
    try {
      const response = await api.get('/outreach/campaigns', { params });
      return response.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to fetch campaigns');
    }
  }
);

export const fetchCampaignById = createAsyncThunk(
  'campaigns/fetchCampaignById',
  async (campaignId: string, { rejectWithValue }) => {
    try {
      const response = await api.get(`/outreach/campaigns/${campaignId}`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to fetch campaign');
    }
  }
);

export const createCampaign = createAsyncThunk(
  'campaigns/createCampaign',
  async (campaignData: CampaignFormData, { rejectWithValue }) => {
    try {
      const response = await api.post('/outreach/campaigns', campaignData);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to create campaign');
    }
  }
);

export const updateCampaign = createAsyncThunk(
  'campaigns/updateCampaign',
  async ({ campaignId, data }: { campaignId: string; data: Partial<CampaignFormData> }, { rejectWithValue }) => {
    try {
      const response = await api.put(`/outreach/campaigns/${campaignId}`, data);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to update campaign');
    }
  }
);

export const deleteCampaign = createAsyncThunk(
  'campaigns/deleteCampaign',
  async (campaignId: string, { rejectWithValue }) => {
    try {
      await api.delete(`/outreach/campaigns/${campaignId}`);
      return campaignId;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to delete campaign');
    }
  }
);

export const startCampaign = createAsyncThunk(
  'campaigns/startCampaign',
  async (campaignId: string, { rejectWithValue }) => {
    try {
      const response = await api.post(`/outreach/campaigns/${campaignId}/start`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to start campaign');
    }
  }
);

export const pauseCampaign = createAsyncThunk(
  'campaigns/pauseCampaign',
  async (campaignId: string, { rejectWithValue }) => {
    try {
      const response = await api.post(`/outreach/campaigns/${campaignId}/pause`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to pause campaign');
    }
  }
);

export const resumeCampaign = createAsyncThunk(
  'campaigns/resumeCampaign',
  async (campaignId: string, { rejectWithValue }) => {
    try {
      const response = await api.post(`/outreach/campaigns/${campaignId}/resume`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to resume campaign');
    }
  }
);

export const fetchCampaignAnalytics = createAsyncThunk(
  'campaigns/fetchCampaignAnalytics',
  async (campaignId: string, { rejectWithValue }) => {
    try {
      const response = await api.get(`/outreach/campaigns/${campaignId}/analytics`);
      return { campaignId, analytics: response.data.data };
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to fetch campaign analytics');
    }
  }
);

// Campaigns slice
const campaignsSlice = createSlice({
  name: 'campaigns',
  initialState,
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
    setCurrentCampaign: (state, action: PayloadAction<OutreachCampaign | null>) => {
      state.currentCampaign = action.payload;
    },
    setFilters: (state, action: PayloadAction<Partial<CampaignsState['filters']>>) => {
      state.filters = { ...state.filters, ...action.payload };
      state.pagination.page = 1; // Reset to first page when filters change
    },
    clearFilters: (state) => {
      state.filters = {};
      state.pagination.page = 1;
    },
    setPagination: (state, action: PayloadAction<Partial<CampaignsState['pagination']>>) => {
      state.pagination = { ...state.pagination, ...action.payload };
    },
    updateCampaignStatus: (state, action: PayloadAction<{ campaignId: string; status: CampaignStatus }>) => {
      const { campaignId, status } = action.payload;
      
      // Update in campaigns list
      const campaignIndex = state.campaigns.findIndex(campaign => campaign.id === campaignId);
      if (campaignIndex !== -1) {
        state.campaigns[campaignIndex].status = status;
      }
      
      // Update current campaign if it matches
      if (state.currentCampaign?.id === campaignId) {
        state.currentCampaign.status = status;
      }
    },
    updateCampaignStats: (state, action: PayloadAction<{
      campaignId: string;
      stats: {
        sent_count?: number;
        opened_count?: number;
        replied_count?: number;
      };
    }>) => {
      const { campaignId, stats } = action.payload;
      
      // Update in campaigns list
      const campaignIndex = state.campaigns.findIndex(campaign => campaign.id === campaignId);
      if (campaignIndex !== -1) {
        Object.assign(state.campaigns[campaignIndex], stats);
      }
      
      // Update current campaign if it matches
      if (state.currentCampaign?.id === campaignId) {
        Object.assign(state.currentCampaign, stats);
      }
    },
    clearCampaigns: (state) => {
      state.campaigns = [];
      state.currentCampaign = null;
      state.pagination = initialState.pagination;
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    // Fetch Campaigns
    builder
      .addCase(fetchCampaigns.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(fetchCampaigns.fulfilled, (state, action) => {
        state.isLoading = false;
        state.campaigns = action.payload.data;
        state.pagination = action.payload.pagination;
        state.error = null;
      })
      .addCase(fetchCampaigns.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Fetch Campaign by ID
    builder
      .addCase(fetchCampaignById.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(fetchCampaignById.fulfilled, (state, action) => {
        state.isLoading = false;
        state.currentCampaign = action.payload;
        state.error = null;
      })
      .addCase(fetchCampaignById.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Create Campaign
    builder
      .addCase(createCampaign.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(createCampaign.fulfilled, (state, action) => {
        state.isLoading = false;
        state.campaigns.unshift(action.payload);
        state.pagination.total += 1;
        state.error = null;
      })
      .addCase(createCampaign.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Update Campaign
    builder
      .addCase(updateCampaign.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(updateCampaign.fulfilled, (state, action) => {
        state.isLoading = false;
        const index = state.campaigns.findIndex(campaign => campaign.id === action.payload.id);
        if (index !== -1) {
          state.campaigns[index] = action.payload;
        }
        if (state.currentCampaign?.id === action.payload.id) {
          state.currentCampaign = action.payload;
        }
        state.error = null;
      })
      .addCase(updateCampaign.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Delete Campaign
    builder
      .addCase(deleteCampaign.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(deleteCampaign.fulfilled, (state, action) => {
        state.isLoading = false;
        state.campaigns = state.campaigns.filter(campaign => campaign.id !== action.payload);
        if (state.currentCampaign?.id === action.payload) {
          state.currentCampaign = null;
        }
        state.pagination.total -= 1;
        state.error = null;
      })
      .addCase(deleteCampaign.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Start Campaign
    builder
      .addCase(startCampaign.fulfilled, (state, action) => {
        const index = state.campaigns.findIndex(campaign => campaign.id === action.payload.id);
        if (index !== -1) {
          state.campaigns[index] = action.payload;
        }
        if (state.currentCampaign?.id === action.payload.id) {
          state.currentCampaign = action.payload;
        }
      })
      .addCase(startCampaign.rejected, (state, action) => {
        state.error = action.payload as string;
      });

    // Pause Campaign
    builder
      .addCase(pauseCampaign.fulfilled, (state, action) => {
        const index = state.campaigns.findIndex(campaign => campaign.id === action.payload.id);
        if (index !== -1) {
          state.campaigns[index] = action.payload;
        }
        if (state.currentCampaign?.id === action.payload.id) {
          state.currentCampaign = action.payload;
        }
      })
      .addCase(pauseCampaign.rejected, (state, action) => {
        state.error = action.payload as string;
      });

    // Resume Campaign
    builder
      .addCase(resumeCampaign.fulfilled, (state, action) => {
        const index = state.campaigns.findIndex(campaign => campaign.id === action.payload.id);
        if (index !== -1) {
          state.campaigns[index] = action.payload;
        }
        if (state.currentCampaign?.id === action.payload.id) {
          state.currentCampaign = action.payload;
        }
      })
      .addCase(resumeCampaign.rejected, (state, action) => {
        state.error = action.payload as string;
      });

    // Fetch Campaign Analytics
    builder
      .addCase(fetchCampaignAnalytics.fulfilled, (state, action) => {
        // You can store analytics data in the campaign object or separate analytics state
        // For now, we'll just clear any error
        state.error = null;
      })
      .addCase(fetchCampaignAnalytics.rejected, (state, action) => {
        state.error = action.payload as string;
      });
  },
});

export const {
  clearError,
  setCurrentCampaign,
  setFilters,
  clearFilters,
  setPagination,
  updateCampaignStatus,
  updateCampaignStats,
  clearCampaigns,
} = campaignsSlice.actions;

// Selectors
export const selectCampaigns = (state: { campaigns: CampaignsState }) => state.campaigns.campaigns;
export const selectCurrentCampaign = (state: { campaigns: CampaignsState }) => state.campaigns.currentCampaign;
export const selectCampaignsLoading = (state: { campaigns: CampaignsState }) => state.campaigns.isLoading;
export const selectCampaignsError = (state: { campaigns: CampaignsState }) => state.campaigns.error;
export const selectCampaignsPagination = (state: { campaigns: CampaignsState }) => state.campaigns.pagination;
export const selectCampaignsFilters = (state: { campaigns: CampaignsState }) => state.campaigns.filters;

// Derived selectors
export const selectActiveCampaigns = (state: { campaigns: CampaignsState }) =>
  state.campaigns.campaigns.filter(campaign => campaign.status === 'active');

export const selectDraftCampaigns = (state: { campaigns: CampaignsState }) =>
  state.campaigns.campaigns.filter(campaign => campaign.status === 'draft');

export const selectCompletedCampaigns = (state: { campaigns: CampaignsState }) =>
  state.campaigns.campaigns.filter(campaign => campaign.status === 'completed');

export default campaignsSlice.reducer;
