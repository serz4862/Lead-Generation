// Navigation and routing type definitions

import { ReactNode } from 'react';

export interface NavigationItem {
  id: string;
  title: string;
  path: string;
  icon?: ReactNode;
  badge?: string | number;
  disabled?: boolean;
  children?: NavigationItem[];
  roles?: string[];
  permissions?: string[];
}

export interface BreadcrumbItem {
  title: string;
  path?: string;
  active?: boolean;
}

export interface TabItem {
  id: string;
  label: string;
  content: ReactNode;
  disabled?: boolean;
  badge?: string | number;
  icon?: ReactNode;
}

export interface RouteConfig {
  path: string;
  component: React.ComponentType<any>;
  layout?: React.ComponentType<any>;
  protected?: boolean;
  roles?: string[];
  permissions?: string[];
  exact?: boolean;
  redirect?: string;
}

export interface MenuAction {
  id: string;
  title: string;
  icon?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
  divider?: boolean;
}

export interface DrawerConfig {
  anchor: 'left' | 'right' | 'top' | 'bottom';
  variant: 'permanent' | 'persistent' | 'temporary';
  width: number;
  collapsible?: boolean;
  collapsed?: boolean;
}

export interface LayoutProps {
  children: ReactNode;
  header?: ReactNode;
  sidebar?: ReactNode;
  footer?: ReactNode;
}

export interface SidebarProps {
  navigation: NavigationItem[];
  currentPath: string;
  collapsed?: boolean;
  onToggle?: () => void;
  onNavigate?: (path: string) => void;
}

export interface HeaderProps {
  title?: string;
  breadcrumbs?: BreadcrumbItem[];
  actions?: MenuAction[];
  user?: {
    name: string;
    email: string;
    avatar?: string;
  };
  onUserMenuClick?: () => void;
  onNotificationClick?: () => void;
  notificationCount?: number;
}

export interface PageLayoutProps {
  title: string;
  subtitle?: string;
  breadcrumbs?: BreadcrumbItem[];
  actions?: ReactNode;
  tabs?: TabItem[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  children: ReactNode;
}

export interface DataTableAction {
  id: string;
  title: string;
  icon?: ReactNode;
  onClick: (item: any) => void;
  disabled?: (item: any) => boolean;
  visible?: (item: any) => boolean;
  color?: 'primary' | 'secondary' | 'error' | 'warning' | 'info' | 'success';
}

export interface FilterPanelProps {
  filters: FilterConfig[];
  values: Record<string, any>;
  onChange: (filters: Record<string, any>) => void;
  onReset: () => void;
  onApply: () => void;
}

export interface FilterConfig {
  key: string;
  label: string;
  type: 'text' | 'select' | 'multiselect' | 'date' | 'daterange' | 'number' | 'boolean';
  options?: { value: any; label: string }[];
  placeholder?: string;
  multiple?: boolean;
}

export interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onSearch: (value: string) => void;
  placeholder?: string;
  suggestions?: string[];
  loading?: boolean;
  debounceMs?: number;
}

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  pageSizeOptions?: number[];
  showFirstLastButtons?: boolean;
}

export interface NotificationProps {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
  actions?: {
    label: string;
    onClick: () => void;
  }[];
  duration?: number;
  persistent?: boolean;
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  actions?: ReactNode;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  fullScreen?: boolean;
  disableBackdropClick?: boolean;
  disableEscapeKeyDown?: boolean;
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}

export interface LoadingStateProps {
  loading: boolean;
  error?: string | null;
  empty?: boolean;
  emptyMessage?: string;
  children: ReactNode;
  skeleton?: ReactNode;
}

export interface ErrorBoundaryState {
  hasError: boolean;
  error?: Error;
  errorInfo?: any;
}

export interface ProtectedRouteProps {
  children: ReactNode;
  roles?: string[];
  permissions?: string[];
  fallback?: ReactNode;
  redirect?: string;
}

// URL and query parameter types
export interface URLParams {
  [key: string]: string | string[] | undefined;
}

export interface QueryParams {
  page?: number;
  limit?: number;
  sort?: string;
  order?: 'asc' | 'desc';
  search?: string;
  filters?: Record<string, any>;
}

export interface NavigationContext {
  currentPath: string;
  history: string[];
  navigate: (path: string, options?: { replace?: boolean; state?: any }) => void;
  goBack: () => void;
  goForward: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
}

// Theme and UI state types
export interface ThemeConfig {
  mode: 'light' | 'dark';
  primaryColor: string;
  secondaryColor: string;
  fontSize: 'small' | 'medium' | 'large';
  borderRadius: number;
  spacing: number;
}

export interface UIState {
  theme: ThemeConfig;
  sidebarOpen: boolean;
  sidebarCollapsed: boolean;
  loading: boolean;
  notifications: NotificationProps[];
  modals: Record<string, boolean>;
}

export interface LayoutState {
  headerHeight: number;
  sidebarWidth: number;
  footerHeight: number;
  contentPadding: number;
  breakpoint: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}
