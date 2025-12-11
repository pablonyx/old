// QA Suite Types

import type { SuiteWithInfo } from '@/generated';

export interface QASuiteMetrics {
  suite_id: number;
  flow_count: number;
  active_swarms: number;
  total_bugs: number;
  critical_bugs: number;
  high_bugs: number;
  last_qa_run?: string | null;
  success_rate?: number | null;
}

export interface FlowWithMetrics {
  id: string;
  title: string;
  description: string;
  step_count?: number;
  source_test_ids?: number[];
  created_at: string;
  last_run_at?: string;
  success_rate?: number;
  avg_duration_ms?: number;
  steps_json?: any[];
  file_ids?: number[];
  related_file_context?: string | null;
}

export interface ActiveSwarmRun {
  swarm_job_id: string;
  flow_title: string;
  flow_id: string;
  status: string;
  progress_percent: number;
  completed_iterations: number;
  total_iterations: number;
  bugs_found: number;
  duration_minutes: number;
  started_at: string;
}

export interface CompletedSwarmRun {
  swarm_job_id: string;
  flow_ids: string[];
  status: string;
  total_iterations: number;
  bugs_found: number;
  duration_minutes: number;
  started_at: string;
  finished_at: string;
  success_rate: number;
}

export interface BugWithContext {
  id: string;
  flow_id?: string;
  flow_title?: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  description: string;
  url: string;
  occurrence_count: number;
  error_type?: string;
  assigned_to_user_id?: number;
  assigned_to_name?: string;
  first_seen_at: string;
  last_seen_at?: string;
  reproduction_steps?: string[];
  step_info?: any;
}

export interface QASuiteDashboard {
  suite: SuiteWithInfo;
  metrics: QASuiteMetrics;
  recent_flows: FlowWithMetrics[];
  active_swarms: ActiveSwarmRun[];
  recent_completed_swarms: CompletedSwarmRun[];
  recent_bugs: BugWithContext[];
}

export interface QASuiteListResponse {
  suites: SuiteWithInfo[];
  metrics: Record<string, QASuiteMetrics>;
}

export interface FlowDiscoveryRequest {
  suite_id: number;
  test_ids?: number[];
  max_flows?: number;
  min_confidence?: number;
  auth_module_id?: number | null;
  auth_module_variables?: Record<string, string> | null;
}

export interface SuiteSwarmRequest {
  flow_ids: string[];
  personas?: string[];
  iterations_per_flow?: number;
  base_url_override?: string;
  auth_module_id?: number | null;
  auth_module_variables?: Record<string, string> | null;
}
