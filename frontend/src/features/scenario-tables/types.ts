export interface ScenarioColumn {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'url';
  description?: string;
  required?: boolean;
  default_value?: any;
}

export interface ScenarioRow {
  id: string;
  enabled: boolean;
  name: string;
  data: Record<string, any>;
}
