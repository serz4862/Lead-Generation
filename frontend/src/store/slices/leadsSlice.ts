import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import { Lead, LeadStatus, LeadFormData } from '../../types';
import api from '../../services/api';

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
    confidence_min?: number;
    confidence_max?: number;
  };
  sortBy: {
    field: string;
    direction: 'asc' | 'desc';
  };
}

const initialState: LeadsState = {
  leads: [],
  currentLead: null,
  isLoading: false,
  error: null,
  pagination: {
    page: 1,
    limit: 25,
    total: 0,
    pages: 0,
  },
  filters: {},
  sortBy: {
    field: 'created_at',
    direction: 'desc',
  },
};

// Async thunks
export const fetchLeads = createAsyncThunk(
  'leads/fetchLeads',
  async (params?: {
    page?: number;
    limit?: number;
    status?: LeadStatus[];
    tags?: string[];
    search?: string;
    sort_field?: string;
    sort_direction?: 'asc' | 'desc';
  }, { rejectWithValue }) => {
    try {
      const response = await api.get('/leads', { params });
      return response.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to fetch leads');
    }
  }
);

export const fetchLeadById = createAsyncThunk(
  'leads/fetchLeadById',
  async (leadId: string, { rejectWithValue }) => {
    try {
      const response = await api.get(`/leads/${leadId}`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to fetch lead');
    }
  }
);

export const createLead = createAsyncThunk(
  'leads/createLead',
  async (leadData: LeadFormData, { rejectWithValue }) => {
    try {
      const response = await api.post('/leads', leadData);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to create lead');
    }
  }
);

export const updateLead = createAsyncThunk(
  'leads/updateLead',
  async ({ leadId, data }: { leadId: string; data: Partial<LeadFormData> }, { rejectWithValue }) => {
    try {
      const response = await api.put(`/leads/${leadId}`, data);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to update lead');
    }
  }
);

export const deleteLead = createAsyncThunk(
  'leads/deleteLead',
  async (leadId: string, { rejectWithValue }) => {
    try {
      await api.delete(`/leads/${leadId}`);
      return leadId;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to delete lead');
    }
  }
);

export const bulkUpdateLeads = createAsyncThunk(
  'leads/bulkUpdateLeads',
  async ({ leadIds, data }: { leadIds: string[]; data: Partial<LeadFormData> }, { rejectWithValue }) => {
    try {
      const response = await api.patch('/leads/bulk', { lead_ids: leadIds, ...data });
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to bulk update leads');
    }
  }
);

export const enrichLead = createAsyncThunk(
  'leads/enrichLead',
  async (leadId: string, { rejectWithValue }) => {
    try {
      const response = await api.post(`/leads/${leadId}/enrich`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to enrich lead');
    }
  }
);

export const exportLeads = createAsyncThunk(
  'leads/exportLeads',
  async (params: {
    format: 'csv' | 'xlsx' | 'json';
    filters?: any;
    fields?: string[];
  }, { rejectWithValue }) => {
    try {
      const response = await api.post('/batch/export', params, {
        responseType: 'blob',
      });
      return response.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to export leads');
    }
  }
);

// Leads slice
const leadsSlice = createSlice({
  name: 'leads',
  initialState,
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
    setCurrentLead: (state, action: PayloadAction<Lead | null>) => {
      state.currentLead = action.payload;
    },
    setFilters: (state, action: PayloadAction<Partial<LeadsState['filters']>>) => {
      state.filters = { ...state.filters, ...action.payload };
      state.pagination.page = 1; // Reset to first page when filters change
    },
    clearFilters: (state) => {
      state.filters = {};
      state.pagination.page = 1;
    },
    setSortBy: (state, action: PayloadAction<{ field: string; direction: 'asc' | 'desc' }>) => {
      state.sortBy = action.payload;
    },
    setPagination: (state, action: PayloadAction<Partial<LeadsState['pagination']>>) => {
      state.pagination = { ...state.pagination, ...action.payload };
    },
    addLead: (state, action: PayloadAction<Lead>) => {
      state.leads.unshift(action.payload);
      state.pagination.total += 1;
    },
    removeLead: (state, action: PayloadAction<string>) => {
      state.leads = state.leads.filter(lead => lead.id !== action.payload);
      state.pagination.total -= 1;
      if (state.currentLead?.id === action.payload) {
        state.currentLead = null;
      }
    },
    updateLeadInList: (state, action: PayloadAction<Lead>) => {
      const index = state.leads.findIndex(lead => lead.id === action.payload.id);
      if (index !== -1) {
        state.leads[index] = action.payload;
      }
      if (state.currentLead?.id === action.payload.id) {
        state.currentLead = action.payload;
      }
    },
    clearLeads: (state) => {
      state.leads = [];
      state.currentLead = null;
      state.pagination = initialState.pagination;
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    // Fetch Leads
    builder
      .addCase(fetchLeads.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(fetchLeads.fulfilled, (state, action) => {
        state.isLoading = false;
        state.leads = action.payload.data;
        state.pagination = action.payload.pagination;
        state.error = null;
      })
      .addCase(fetchLeads.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Fetch Lead by ID
    builder
      .addCase(fetchLeadById.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(fetchLeadById.fulfilled, (state, action) => {
        state.isLoading = false;
        state.currentLead = action.payload;
        state.error = null;
      })
      .addCase(fetchLeadById.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Create Lead
    builder
      .addCase(createLead.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(createLead.fulfilled, (state, action) => {
        state.isLoading = false;
        state.leads.unshift(action.payload);
        state.pagination.total += 1;
        state.error = null;
      })
      .addCase(createLead.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Update Lead
    builder
      .addCase(updateLead.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(updateLead.fulfilled, (state, action) => {
        state.isLoading = false;
        const index = state.leads.findIndex(lead => lead.id === action.payload.id);
        if (index !== -1) {
          state.leads[index] = action.payload;
        }
        if (state.currentLead?.id === action.payload.id) {
          state.currentLead = action.payload;
        }
        state.error = null;
      })
      .addCase(updateLead.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Delete Lead
    builder
      .addCase(deleteLead.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(deleteLead.fulfilled, (state, action) => {
        state.isLoading = false;
        state.leads = state.leads.filter(lead => lead.id !== action.payload);
        if (state.currentLead?.id === action.payload) {
          state.currentLead = null;
        }
        state.pagination.total -= 1;
        state.error = null;
      })
      .addCase(deleteLead.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Bulk Update Leads
    builder
      .addCase(bulkUpdateLeads.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(bulkUpdateLeads.fulfilled, (state, action) => {
        state.isLoading = false;
        // Update leads in the list
        action.payload.forEach((updatedLead: Lead) => {
          const index = state.leads.findIndex(lead => lead.id === updatedLead.id);
          if (index !== -1) {
            state.leads[index] = updatedLead;
          }
        });
        state.error = null;
      })
      .addCase(bulkUpdateLeads.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Enrich Lead
    builder
      .addCase(enrichLead.pending, (state) => {
        state.error = null;
      })
      .addCase(enrichLead.fulfilled, (state, action) => {
        const index = state.leads.findIndex(lead => lead.id === action.payload.id);
        if (index !== -1) {
          state.leads[index] = action.payload;
        }
        if (state.currentLead?.id === action.payload.id) {
          state.currentLead = action.payload;
        }
        state.error = null;
      })
      .addCase(enrichLead.rejected, (state, action) => {
        state.error = action.payload as string;
      });

    // Export Leads
    builder
      .addCase(exportLeads.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(exportLeads.fulfilled, (state) => {
        state.isLoading = false;
        state.error = null;
      })
      .addCase(exportLeads.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });
  },
});

export const {
  clearError,
  setCurrentLead,
  setFilters,
  clearFilters,
  setSortBy,
  setPagination,
  addLead,
  removeLead,
  updateLeadInList,
  clearLeads,
} = leadsSlice.actions;

// Selectors
export const selectLeads = (state: { leads: LeadsState }) => state.leads.leads;
export const selectCurrentLead = (state: { leads: LeadsState }) => state.leads.currentLead;
export const selectLeadsLoading = (state: { leads: LeadsState }) => state.leads.isLoading;
export const selectLeadsError = (state: { leads: LeadsState }) => state.leads.error;
export const selectLeadsPagination = (state: { leads: LeadsState }) => state.leads.pagination;
export const selectLeadsFilters = (state: { leads: LeadsState }) => state.leads.filters;
export const selectLeadsSortBy = (state: { leads: LeadsState }) => state.leads.sortBy;

export default leadsSlice.reducer;
