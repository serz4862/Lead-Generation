import { createSlice, createAsyncThunk, PayloadAction } from '@reduxjs/toolkit';
import { SearchJob, Lead, LeadSearchFormData, JobStatus } from '../../types';
import api from '../../services/api';

export interface SearchState {
  activeSearches: SearchJob[];
  searchResults: Lead[];
  currentSearch: SearchJob | null;
  isLoading: boolean;
  error: string | null;
}

const initialState: SearchState = {
  activeSearches: [],
  searchResults: [],
  currentSearch: null,
  isLoading: false,
  error: null,
};

// Async thunks
export const startLeadSearch = createAsyncThunk(
  'search/startLeadSearch',
  async (searchData: LeadSearchFormData, { rejectWithValue }) => {
    try {
      const response = await api.post('/lead-search', {
        query: searchData,
        limit: searchData.limit || 50,
      });
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to start search');
    }
  }
);

export const fetchSearchStatus = createAsyncThunk(
  'search/fetchSearchStatus',
  async (searchId: string, { rejectWithValue }) => {
    try {
      const response = await api.get(`/lead-search/${searchId}/status`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to fetch search status');
    }
  }
);

export const fetchSearchResults = createAsyncThunk(
  'search/fetchSearchResults',
  async (searchId: string, { rejectWithValue }) => {
    try {
      const response = await api.get(`/lead-search/${searchId}/results`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to fetch search results');
    }
  }
);

export const fetchActiveSearches = createAsyncThunk(
  'search/fetchActiveSearches',
  async (_, { rejectWithValue }) => {
    try {
      const response = await api.get('/lead-search');
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to fetch active searches');
    }
  }
);

export const cancelSearch = createAsyncThunk(
  'search/cancelSearch',
  async (searchId: string, { rejectWithValue }) => {
    try {
      await api.delete(`/lead-search/${searchId}`);
      return searchId;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to cancel search');
    }
  }
);

export const retrySearch = createAsyncThunk(
  'search/retrySearch',
  async (searchId: string, { rejectWithValue }) => {
    try {
      const response = await api.post(`/lead-search/${searchId}/retry`);
      return response.data.data;
    } catch (error: any) {
      return rejectWithValue(error.response?.data?.message || 'Failed to retry search');
    }
  }
);

// Search slice
const searchSlice = createSlice({
  name: 'search',
  initialState,
  reducers: {
    clearError: (state) => {
      state.error = null;
    },
    setCurrentSearch: (state, action: PayloadAction<SearchJob | null>) => {
      state.currentSearch = action.payload;
    },
    updateSearchProgress: (state, action: PayloadAction<{ searchId: string; progress: number; status?: JobStatus }>) => {
      const { searchId, progress, status } = action.payload;
      
      // Update in active searches
      const searchIndex = state.activeSearches.findIndex(search => search.id === searchId);
      if (searchIndex !== -1) {
        state.activeSearches[searchIndex].progress = progress;
        if (status) {
          state.activeSearches[searchIndex].status = status;
        }
      }
      
      // Update current search if it matches
      if (state.currentSearch?.id === searchId) {
        state.currentSearch.progress = progress;
        if (status) {
          state.currentSearch.status = status;
        }
      }
    },
    removeSearchFromActive: (state, action: PayloadAction<string>) => {
      state.activeSearches = state.activeSearches.filter(search => search.id !== action.payload);
      if (state.currentSearch?.id === action.payload) {
        state.currentSearch = null;
      }
    },
    clearSearchResults: (state) => {
      state.searchResults = [];
    },
    clearActiveSearches: (state) => {
      state.activeSearches = [];
      state.currentSearch = null;
    },
    addSearchResult: (state, action: PayloadAction<Lead>) => {
      // Add to results if not already present
      const exists = state.searchResults.find(lead => lead.id === action.payload.id);
      if (!exists) {
        state.searchResults.push(action.payload);
      }
    },
    addSearchResults: (state, action: PayloadAction<Lead[]>) => {
      // Add multiple results, filtering out duplicates
      action.payload.forEach(lead => {
        const exists = state.searchResults.find(existing => existing.id === lead.id);
        if (!exists) {
          state.searchResults.push(lead);
        }
      });
    },
  },
  extraReducers: (builder) => {
    // Start Lead Search
    builder
      .addCase(startLeadSearch.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(startLeadSearch.fulfilled, (state, action) => {
        state.isLoading = false;
        state.activeSearches.push(action.payload);
        state.currentSearch = action.payload;
        state.error = null;
      })
      .addCase(startLeadSearch.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Fetch Search Status
    builder
      .addCase(fetchSearchStatus.fulfilled, (state, action) => {
        const searchIndex = state.activeSearches.findIndex(search => search.id === action.payload.id);
        if (searchIndex !== -1) {
          state.activeSearches[searchIndex] = action.payload;
        }
        if (state.currentSearch?.id === action.payload.id) {
          state.currentSearch = action.payload;
        }
      })
      .addCase(fetchSearchStatus.rejected, (state, action) => {
        state.error = action.payload as string;
      });

    // Fetch Search Results
    builder
      .addCase(fetchSearchResults.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(fetchSearchResults.fulfilled, (state, action) => {
        state.isLoading = false;
        state.searchResults = action.payload;
        state.error = null;
      })
      .addCase(fetchSearchResults.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Fetch Active Searches
    builder
      .addCase(fetchActiveSearches.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(fetchActiveSearches.fulfilled, (state, action) => {
        state.isLoading = false;
        state.activeSearches = action.payload;
        state.error = null;
      })
      .addCase(fetchActiveSearches.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });

    // Cancel Search
    builder
      .addCase(cancelSearch.pending, (state) => {
        state.error = null;
      })
      .addCase(cancelSearch.fulfilled, (state, action) => {
        state.activeSearches = state.activeSearches.filter(search => search.id !== action.payload);
        if (state.currentSearch?.id === action.payload) {
          state.currentSearch = null;
        }
        state.error = null;
      })
      .addCase(cancelSearch.rejected, (state, action) => {
        state.error = action.payload as string;
      });

    // Retry Search
    builder
      .addCase(retrySearch.pending, (state) => {
        state.error = null;
      })
      .addCase(retrySearch.fulfilled, (state, action) => {
        const searchIndex = state.activeSearches.findIndex(search => search.id === action.payload.id);
        if (searchIndex !== -1) {
          state.activeSearches[searchIndex] = action.payload;
        } else {
          state.activeSearches.push(action.payload);
        }
        state.currentSearch = action.payload;
        state.error = null;
      })
      .addCase(retrySearch.rejected, (state, action) => {
        state.error = action.payload as string;
      });
  },
});

export const {
  clearError,
  setCurrentSearch,
  updateSearchProgress,
  removeSearchFromActive,
  clearSearchResults,
  clearActiveSearches,
  addSearchResult,
  addSearchResults,
} = searchSlice.actions;

// Selectors
export const selectActiveSearches = (state: { search: SearchState }) => state.search.activeSearches;
export const selectSearchResults = (state: { search: SearchState }) => state.search.searchResults;
export const selectCurrentSearch = (state: { search: SearchState }) => state.search.currentSearch;
export const selectSearchLoading = (state: { search: SearchState }) => state.search.isLoading;
export const selectSearchError = (state: { search: SearchState }) => state.search.error;

// Derived selectors
export const selectPendingSearches = (state: { search: SearchState }) => 
  state.search.activeSearches.filter(search => search.status === 'pending' || search.status === 'processing');

export const selectCompletedSearches = (state: { search: SearchState }) => 
  state.search.activeSearches.filter(search => search.status === 'completed');

export const selectFailedSearches = (state: { search: SearchState }) => 
  state.search.activeSearches.filter(search => search.status === 'failed');

export default searchSlice.reducer;
