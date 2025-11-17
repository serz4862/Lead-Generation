import { configureStore, combineReducers } from '@reduxjs/toolkit';
import { persistStore, persistReducer } from 'redux-persist';
import storage from 'redux-persist/lib/storage';
import { TypedUseSelectorHook, useDispatch, useSelector } from 'react-redux';

// Import reducers
import authReducer from './slices/authSlice';
import leadsReducer from './slices/leadsSlice';
import searchReducer from './slices/searchSlice';
import campaignsReducer from './slices/campaignsSlice';
import integrationsReducer from './slices/integrationsSlice';
import uiReducer from './slices/uiSlice';

// Root reducer
const rootReducer = combineReducers({
  auth: authReducer,
  leads: leadsReducer,
  search: searchReducer,
  campaigns: campaignsReducer,
  integrations: integrationsReducer,
  ui: uiReducer,
});

// Persist configuration
const persistConfig = {
  key: 'leadforge',
  storage,
  whitelist: ['auth', 'ui'], // Only persist auth and UI state
  blacklist: ['leads', 'search', 'campaigns', 'integrations'], // Don't persist these
};

const persistedReducer = persistReducer(persistConfig, rootReducer);

// Configure store
export const store = configureStore({
  reducer: persistedReducer,
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: ['persist/PERSIST', 'persist/REHYDRATE'],
      },
    }),
  devTools: process.env.NODE_ENV !== 'production',
});

export const persistor = persistStore(store);

// Export types
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

// Export typed hooks
export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;

export default store;
