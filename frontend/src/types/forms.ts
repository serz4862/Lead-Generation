// Form-related type definitions

import { Control, FieldErrors, UseFormRegister } from 'react-hook-form';

// Form field types
export interface FormFieldProps {
  name: string;
  label: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  helperText?: string;
}

export interface TextFieldProps extends FormFieldProps {
  type?: 'text' | 'email' | 'password' | 'tel' | 'url';
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
}

export interface SelectFieldProps extends FormFieldProps {
  options: SelectOption[];
  multiple?: boolean;
}

export interface SelectOption {
  value: string | number;
  label: string;
  disabled?: boolean;
}

export interface CheckboxFieldProps extends FormFieldProps {
  checked?: boolean;
}

export interface RadioFieldProps extends FormFieldProps {
  options: RadioOption[];
}

export interface RadioOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface DateFieldProps extends FormFieldProps {
  minDate?: Date;
  maxDate?: Date;
  format?: string;
}

export interface FileFieldProps extends FormFieldProps {
  accept?: string;
  multiple?: boolean;
  maxSize?: number;
}

// Form validation schemas
export interface ValidationRule {
  required?: boolean | string;
  minLength?: {
    value: number;
    message: string;
  };
  maxLength?: {
    value: number;
    message: string;
  };
  pattern?: {
    value: RegExp;
    message: string;
  };
  validate?: (value: any) => boolean | string;
}

// Specific form data types
export interface LoginFormData {
  email: string;
  password: string;
  remember?: boolean;
}

export interface RegisterFormData {
  email: string;
  password: string;
  confirmPassword: string;
  first_name: string;
  last_name: string;
  company?: string;
  phone?: string;
  terms: boolean;
}

export interface ForgotPasswordFormData {
  email: string;
}

export interface ResetPasswordFormData {
  password: string;
  confirmPassword: string;
  token: string;
}

export interface ProfileFormData {
  first_name: string;
  last_name: string;
  email: string;
  company?: string;
  phone?: string;
}

export interface PasswordChangeFormData {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface LeadFormData {
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  company_name?: string;
  job_title?: string;
  department?: string;
  seniority_level?: string;
  linkedin_url?: string;
  twitter_url?: string;
  tags?: string[];
  status: 'new' | 'contacted' | 'qualified' | 'converted' | 'disqualified';
  notes?: string;
}

export interface LeadSearchFormData {
  keywords?: string;
  industry?: string;
  role?: string;
  seniority?: string;
  location?: string;
  company_size?: string;
  technology?: string[];
  funding_stage?: string;
  limit?: number;
  exclude_domains?: string[];
}

export interface CampaignFormData {
  name: string;
  type: 'email' | 'linkedin' | 'cold_call';
  description?: string;
  template_id: string;
  lead_ids: string[];
  schedule_type: 'immediate' | 'scheduled' | 'sequence';
  schedule_date?: Date;
  sequence_steps?: SequenceStepFormData[];
}

export interface SequenceStepFormData {
  delay_days: number;
  template_id: string;
  subject?: string;
  content: string;
  channel: 'email' | 'linkedin' | 'sms' | 'whatsapp';
}

export interface TemplateFormData {
  name: string;
  type: 'email' | 'linkedin' | 'sms' | 'whatsapp';
  subject?: string;
  content: string;
  variables: string[];
  tags?: string[];
}

export interface IntegrationFormData {
  provider: 'clearbit' | 'hunter' | 'sendgrid' | 'twilio' | 'stripe' | 'zapier';
  credentials: Record<string, string>;
  settings?: Record<string, any>;
}

export interface WebhookFormData {
  name: string;
  url: string;
  events: string[];
  secret?: string;
  active: boolean;
}

export interface FilterFormData {
  status?: string[];
  tags?: string[];
  created_after?: Date;
  created_before?: Date;
  confidence_min?: number;
  confidence_max?: number;
  sources?: string[];
}

// Form hook types
export interface UseFormProps<T> {
  defaultValues?: Partial<T>;
  validationSchema?: any;
  onSubmit: (data: T) => void | Promise<void>;
}

export interface FormContextType<T> {
  control: Control<T>;
  register: UseFormRegister<T>;
  errors: FieldErrors<T>;
  isSubmitting: boolean;
  isValid: boolean;
  setValue: (name: keyof T, value: any) => void;
  getValues: (name?: keyof T) => any;
  reset: (values?: Partial<T>) => void;
}

// Form step types for multi-step forms
export interface FormStep {
  id: string;
  title: string;
  description?: string;
  component: React.ComponentType<any>;
  validationSchema?: any;
  optional?: boolean;
}

export interface MultiStepFormProps<T> {
  steps: FormStep[];
  initialData?: Partial<T>;
  onComplete: (data: T) => void | Promise<void>;
  onStepChange?: (stepIndex: number) => void;
}

export interface StepperProps {
  steps: FormStep[];
  activeStep: number;
  onStepClick?: (stepIndex: number) => void;
}

// Dynamic form types
export interface DynamicField {
  name: string;
  type: 'text' | 'email' | 'number' | 'select' | 'checkbox' | 'radio' | 'date' | 'file';
  label: string;
  required?: boolean;
  options?: SelectOption[];
  validation?: ValidationRule;
  conditions?: FieldCondition[];
}

export interface FieldCondition {
  field: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'greater_than' | 'less_than';
  value: any;
  action: 'show' | 'hide' | 'enable' | 'disable' | 'require';
}

export interface DynamicFormProps {
  fields: DynamicField[];
  initialValues?: Record<string, any>;
  onSubmit: (data: Record<string, any>) => void;
  validationMode?: 'onChange' | 'onBlur' | 'onSubmit';
}
