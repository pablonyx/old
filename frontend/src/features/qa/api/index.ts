import { http } from '@/shared/api/client';

// Type definitions (temporary until OpenAPI generation)
export interface ScoutRunCreate {
  entry_url: string;
  max_pages?: number;
  max_time_minutes?: number;
  crawl_strategy?: string;
}

export interface SwarmExecuteRequest {
  flow_ids: string[];
  personas?: string[];
  iterations_per_flow?: number;
  auth_module_id?: number | null;
  auth_module_variables?: Record<string, string> | null;
}

// Scout operations
export const fetchScoutRuns = async () => {
  const response = await http.get('/api/v1/user-qa/scout');
  return response.data;
};

export const createScoutRun = async (data: ScoutRunCreate) => {
  const response = await http.post('/api/v1/user-qa/scout', data);
  return response.data;
};

export const getScoutRun = async (scoutRunId: string) => {
  const response = await http.get(`/api/v1/user-qa/scout/${scoutRunId}`);
  return response.data;
};

// Flow synthesis
export const synthesizeFlows = async (scoutRunId: string) => {
  const response = await http.post(`/api/v1/user-qa/flows/from-scout/${scoutRunId}`);
  return response.data;
};

export const fetchUserFlows = async () => {
  const response = await http.get('/api/v1/user-qa/flows');
  return response.data;
};

export const getUserFlow = async (flowId: string) => {
  const response = await http.get(`/api/v1/user-qa/flows/${flowId}`);
  return response.data;
};

// Swarm execution
export const executeSwarm = async (suiteId: number, data: SwarmExecuteRequest) => {
  const response = await http.post(`/api/v1/qa/suites/${suiteId}/swarm`, data);
  return response.data;
};

export const fetchSwarmJobs = async () => {
  const response = await http.get('/api/v1/swarms');
  return response.data;
};

export const getSwarmJob = async (swarmJobId: string) => {
  const response = await http.get(`/api/v1/swarms/${swarmJobId}`);
  return response.data;
};

export const getFlowSuccessMatrix = async (swarmJobId: string) => {
  const response = await http.get(`/api/v1/user-qa/swarm/matrix/${swarmJobId}`);
  return response.data;
};
