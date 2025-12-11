// Suite-related type definitions

export interface Suite {
  id: string | number;
  name: string;
  description?: string;
  base_url?: string;
  base_url_id?: number;
  notifications_enabled?: boolean;
  notification_trigger?: 'on_failure' | 'always';
  default_auth_module_id?: number | null;
  enable_auth_module_reuse?: boolean;
  auth_module_variables?: Record<string, any> | null;
  browser_settings?: any;
  test_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface SuiteForm {
  name: string;
  description?: string;
  base_url_id?: number;
  notifications_enabled?: boolean;
  notification_trigger?: 'on_failure' | 'always';
  default_auth_module_id?: number | null;
  enable_auth_module_reuse?: boolean;
  auth_module_variables?: Record<string, any> | null;
  browser_settings?: any;
  tags?: string[];
}
