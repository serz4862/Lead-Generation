import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { Notification } from '../../types';

export interface UIState {
  theme: 'light' | 'dark';
  sidebarOpen: boolean;
  sidebarCollapsed: boolean;
  loading: boolean;
  notifications: Notification[];
  modals: Record<string, boolean>;
  breadcrumbs: Array<{
    title: string;
    path?: string;
  }>;
  pageTitle: string;
  searchQuery: string;
  filters: Record<string, any>;
  preferences: {
    itemsPerPage: number;
    autoRefresh: boolean;
    refreshInterval: number;
    notifications: {
      email: boolean;
      push: boolean;
      sound: boolean;
    };
    dashboard: {
      showWelcome: boolean;
      compactMode: boolean;
      defaultView: 'cards' | 'table';
    };
  };
}

const initialState: UIState = {
  theme: 'light',
  sidebarOpen: true,
  sidebarCollapsed: false,
  loading: false,
  notifications: [],
  modals: {},
  breadcrumbs: [],
  pageTitle: 'LeadForge',
  searchQuery: '',
  filters: {},
  preferences: {
    itemsPerPage: 25,
    autoRefresh: false,
    refreshInterval: 30000, // 30 seconds
    notifications: {
      email: true,
      push: true,
      sound: false,
    },
    dashboard: {
      showWelcome: true,
      compactMode: false,
      defaultView: 'table',
    },
  },
};

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    // Theme actions
    setTheme: (state, action: PayloadAction<'light' | 'dark'>) => {
      state.theme = action.payload;
    },
    toggleTheme: (state) => {
      state.theme = state.theme === 'light' ? 'dark' : 'light';
    },

    // Sidebar actions
    setSidebarOpen: (state, action: PayloadAction<boolean>) => {
      state.sidebarOpen = action.payload;
    },
    toggleSidebar: (state) => {
      state.sidebarOpen = !state.sidebarOpen;
    },
    setSidebarCollapsed: (state, action: PayloadAction<boolean>) => {
      state.sidebarCollapsed = action.payload;
    },
    toggleSidebarCollapsed: (state) => {
      state.sidebarCollapsed = !state.sidebarCollapsed;
    },

    // Loading actions
    setLoading: (state, action: PayloadAction<boolean>) => {
      state.loading = action.payload;
    },

    // Notification actions
    addNotification: (state, action: PayloadAction<Omit<Notification, 'id' | 'timestamp'>>) => {
      const notification: Notification = {
        ...action.payload,
        id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
        timestamp: new Date().toISOString(),
      };
      state.notifications.unshift(notification);
      
      // Keep only last 50 notifications
      if (state.notifications.length > 50) {
        state.notifications = state.notifications.slice(0, 50);
      }
    },
    removeNotification: (state, action: PayloadAction<string>) => {
      state.notifications = state.notifications.filter(
        notification => notification.id !== action.payload
      );
    },
    clearNotifications: (state) => {
      state.notifications = [];
    },
    markNotificationAsRead: (state, action: PayloadAction<string>) => {
      const notification = state.notifications.find(n => n.id === action.payload);
      if (notification) {
        // You could add a 'read' property to the notification type if needed
      }
    },

    // Modal actions
    openModal: (state, action: PayloadAction<string>) => {
      state.modals[action.payload] = true;
    },
    closeModal: (state, action: PayloadAction<string>) => {
      state.modals[action.payload] = false;
    },
    toggleModal: (state, action: PayloadAction<string>) => {
      state.modals[action.payload] = !state.modals[action.payload];
    },
    closeAllModals: (state) => {
      Object.keys(state.modals).forEach(key => {
        state.modals[key] = false;
      });
    },

    // Breadcrumb actions
    setBreadcrumbs: (state, action: PayloadAction<Array<{ title: string; path?: string }>>) => {
      state.breadcrumbs = action.payload;
    },
    addBreadcrumb: (state, action: PayloadAction<{ title: string; path?: string }>) => {
      state.breadcrumbs.push(action.payload);
    },
    removeBreadcrumb: (state, action: PayloadAction<number>) => {
      state.breadcrumbs = state.breadcrumbs.slice(0, action.payload);
    },
    clearBreadcrumbs: (state) => {
      state.breadcrumbs = [];
    },

    // Page title actions
    setPageTitle: (state, action: PayloadAction<string>) => {
      state.pageTitle = action.payload;
    },

    // Search actions
    setSearchQuery: (state, action: PayloadAction<string>) => {
      state.searchQuery = action.payload;
    },
    clearSearchQuery: (state) => {
      state.searchQuery = '';
    },

    // Filter actions
    setFilters: (state, action: PayloadAction<Record<string, any>>) => {
      state.filters = { ...state.filters, ...action.payload };
    },
    setFilter: (state, action: PayloadAction<{ key: string; value: any }>) => {
      state.filters[action.payload.key] = action.payload.value;
    },
    removeFilter: (state, action: PayloadAction<string>) => {
      delete state.filters[action.payload];
    },
    clearFilters: (state) => {
      state.filters = {};
    },

    // Preferences actions
    setPreferences: (state, action: PayloadAction<Partial<UIState['preferences']>>) => {
      state.preferences = { ...state.preferences, ...action.payload };
    },
    setPreference: (state, action: PayloadAction<{ key: keyof UIState['preferences']; value: any }>) => {
      (state.preferences as any)[action.payload.key] = action.payload.value;
    },
    setItemsPerPage: (state, action: PayloadAction<number>) => {
      state.preferences.itemsPerPage = action.payload;
    },
    setAutoRefresh: (state, action: PayloadAction<boolean>) => {
      state.preferences.autoRefresh = action.payload;
    },
    setRefreshInterval: (state, action: PayloadAction<number>) => {
      state.preferences.refreshInterval = action.payload;
    },
    setNotificationPreferences: (state, action: PayloadAction<Partial<UIState['preferences']['notifications']>>) => {
      state.preferences.notifications = { ...state.preferences.notifications, ...action.payload };
    },
    setDashboardPreferences: (state, action: PayloadAction<Partial<UIState['preferences']['dashboard']>>) => {
      state.preferences.dashboard = { ...state.preferences.dashboard, ...action.payload };
    },

    // Reset actions
    resetUI: (state) => {
      return { ...initialState, theme: state.theme, preferences: state.preferences };
    },
  },
});

export const {
  // Theme actions
  setTheme,
  toggleTheme,

  // Sidebar actions
  setSidebarOpen,
  toggleSidebar,
  setSidebarCollapsed,
  toggleSidebarCollapsed,

  // Loading actions
  setLoading,

  // Notification actions
  addNotification,
  removeNotification,
  clearNotifications,
  markNotificationAsRead,

  // Modal actions
  openModal,
  closeModal,
  toggleModal,
  closeAllModals,

  // Breadcrumb actions
  setBreadcrumbs,
  addBreadcrumb,
  removeBreadcrumb,
  clearBreadcrumbs,

  // Page title actions
  setPageTitle,

  // Search actions
  setSearchQuery,
  clearSearchQuery,

  // Filter actions
  setFilters,
  setFilter,
  removeFilter,
  clearFilters,

  // Preferences actions
  setPreferences,
  setPreference,
  setItemsPerPage,
  setAutoRefresh,
  setRefreshInterval,
  setNotificationPreferences,
  setDashboardPreferences,

  // Reset actions
  resetUI,
} = uiSlice.actions;

// Selectors
export const selectTheme = (state: { ui: UIState }) => state.ui.theme;
export const selectSidebarOpen = (state: { ui: UIState }) => state.ui.sidebarOpen;
export const selectSidebarCollapsed = (state: { ui: UIState }) => state.ui.sidebarCollapsed;
export const selectLoading = (state: { ui: UIState }) => state.ui.loading;
export const selectNotifications = (state: { ui: UIState }) => state.ui.notifications;
export const selectUnreadNotifications = (state: { ui: UIState }) => 
  state.ui.notifications; // Assuming all notifications are unread for now
export const selectModals = (state: { ui: UIState }) => state.ui.modals;
export const selectModalOpen = (modalId: string) => (state: { ui: UIState }) => 
  state.ui.modals[modalId] || false;
export const selectBreadcrumbs = (state: { ui: UIState }) => state.ui.breadcrumbs;
export const selectPageTitle = (state: { ui: UIState }) => state.ui.pageTitle;
export const selectSearchQuery = (state: { ui: UIState }) => state.ui.searchQuery;
export const selectFilters = (state: { ui: UIState }) => state.ui.filters;
export const selectPreferences = (state: { ui: UIState }) => state.ui.preferences;
export const selectItemsPerPage = (state: { ui: UIState }) => state.ui.preferences.itemsPerPage;
export const selectAutoRefresh = (state: { ui: UIState }) => state.ui.preferences.autoRefresh;
export const selectRefreshInterval = (state: { ui: UIState }) => state.ui.preferences.refreshInterval;
export const selectNotificationPreferences = (state: { ui: UIState }) => state.ui.preferences.notifications;
export const selectDashboardPreferences = (state: { ui: UIState }) => state.ui.preferences.dashboard;

// Utility selectors
export const selectIsDarkMode = (state: { ui: UIState }) => state.ui.theme === 'dark';
export const selectHasUnreadNotifications = (state: { ui: UIState }) => state.ui.notifications.length > 0;
export const selectNotificationCount = (state: { ui: UIState }) => state.ui.notifications.length;

export default uiSlice.reducer;
