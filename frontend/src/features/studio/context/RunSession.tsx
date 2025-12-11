import React, { createContext, useContext, useReducer } from 'react';
import { Action } from '@/generated/commandTypes';

// Define state types
export type LogEvent = {
  ts: string;
  level: string;
  message: string;
  data?: any;
};

export type NetworkEvent = {
  ts: string;
  phase: 'request' | 'response' | 'failed';
  url: string;
  method: string;
  status?: number;
  contentType?: string;
  error?: string;
};

export type Variable = {
  name: string;
  value: any;
  type: string;
  source: 'system' | 'javascript' | 'ai' | 'user' | 'organization' | 'scenario';
  timestamp: number;
  reserved?: boolean;
};

export type CommandResult = {
  actionId: string;
  status: 'passed' | 'error' | 'unknown_command';
  error?: string;
  stored_vars?: Record<string, string>;
  healing_result?: HealingResult;
  original_selector?: string;
  new_selector?: string;
  healing_confidence?: number;
  healing_reason?: string;
};


export type HealingResult = {
  new_selector?: string;
  healing_confidence?: number;
  healing_reason?: string;
  healed?: boolean;
};
export type StepStatus = 'pending' | 'running' | 'passed' | 'failed';

export type RunSessionState = {
  isConnected: boolean;
  currentAction?: Action;
  actions: Action[];
  logs: LogEvent[];
  network: NetworkEvent[];
  results: Record<string, CommandResult>;
  variables: Variable[];
  stepStatuses: Record<string, StepStatus>;
  currentUrl: string;
};

// Define action types
type ConnectAction = { t: 'CONNECT' };
type DisconnectAction = { t: 'DISCONNECT' };
type RunAction = { t: 'RUN', payload: Action };
type LogAction = { t: 'LOG', payload: LogEvent };
type NetworkAction = { t: 'NET', payload: NetworkEvent };
type ResultAction = { t: 'RES', payload: CommandResult };
type ResetAction = { t: 'RESET' };
type SetStepStatusAction = { t: 'SET_STEP_STATUS'; payload: { stepId: string; status: StepStatus } };
type SetCurrentUrlAction = { t: 'SET_CURRENT_URL'; payload: string };
type VariableUpdateAction = { t: 'VARIABLE_UPDATE'; payload: Variable };
type InitScenarioVariablesAction = { t: 'INIT_SCENARIO_VARIABLES'; payload: Variable[] };
type InitOrganizationVariablesAction = { t: 'INIT_ORGANIZATION_VARIABLES'; payload: Variable[] };

type RunSessionAction =
  | ConnectAction
  | DisconnectAction
  | RunAction
  | LogAction
  | NetworkAction
  | ResultAction
  | ResetAction
  | SetStepStatusAction
  | SetCurrentUrlAction
  | VariableUpdateAction
  | InitScenarioVariablesAction
  | InitOrganizationVariablesAction;

// Create initial state
const initialState: RunSessionState = {
  isConnected: false,
  actions: [],
  logs: [],
  network: [],
  results: {},
  variables: [],
  stepStatuses: {},
  currentUrl: '',
};

// Create reducer
function runSessionReducer(state: RunSessionState, action: RunSessionAction): RunSessionState {
  switch (action.t) {
    case 'CONNECT':
      return { ...state, isConnected: true };
    case 'DISCONNECT':
      return { ...state, isConnected: false, currentAction: undefined };
    case 'RUN':
      return {
        ...state,
        currentAction: action.payload,
        actions: [...state.actions, action.payload],
      };
    case 'LOG':
      return {
        ...state,
        logs: [...state.logs, action.payload],
      };
    case 'NET':
      return {
        ...state,
        network: [...state.network, action.payload],
      };
    case 'RES': {
      const result = action.payload;
      // Keep the existing variables array for backward compatibility
      const newVariables = [...state.variables];

      // If there are stored vars from the result, add them as simple variables
      if (result.stored_vars) {
        Object.entries(result.stored_vars).forEach(([name, value]) => {
          const existingIndex = newVariables.findIndex(v => v.name === name);
          const variable: Variable = {
            name,
            value,
            type: typeof value,
            source: 'user',
            timestamp: Date.now(),
          };

          if (existingIndex >= 0) {
            newVariables[existingIndex] = variable;
          } else {
            newVariables.push(variable);
          }
        });
      }

      return {
        ...state,
        results: {
          ...state.results,
          [result.actionId]: result,
        },
        variables: newVariables,
        currentAction: undefined,
      };
    }
    case 'SET_STEP_STATUS': {
      const { stepId, status } = action.payload;
      return {
        ...state,
        stepStatuses: { ...state.stepStatuses, [stepId]: status }
      };
    }
    case 'SET_CURRENT_URL':
      return {
        ...state,
        currentUrl: action.payload
      };
    case 'VARIABLE_UPDATE': {
      const variable = action.payload;

      const newVariables = [...state.variables];
      const existingIndex = newVariables.findIndex(v => v.name === variable.name);

      if (existingIndex >= 0) {
        newVariables[existingIndex] = variable;
      } else {
        newVariables.push(variable);
      }

      return {
        ...state,
        variables: newVariables,
      };
    }
    case 'INIT_SCENARIO_VARIABLES': {
      // Merge scenario variables with existing ones, scenario variables have lower priority
      const scenarioVars = action.payload;
      const existingVarNames = new Set(state.variables.map(v => v.name));

      // Only add scenario variables that don't already exist
      const newScenarioVars = scenarioVars.filter(v => !existingVarNames.has(v.name));

      return {
        ...state,
        variables: [...newScenarioVars, ...state.variables], // Scenario vars first, then existing
      };
    }
    case 'INIT_ORGANIZATION_VARIABLES': {
      // Merge organization variables with existing ones, organization variables have lower priority than user-defined
      const orgVars = action.payload;
      const existingVarNames = new Set(state.variables.map(v => v.name));

      // Only add organization variables that don't already exist
      const newOrgVars = orgVars.filter(v => !existingVarNames.has(v.name));

      return {
        ...state,
        variables: [...newOrgVars, ...state.variables], // Org vars first, then existing
      };
    }
    case 'RESET':
      return initialState;
    default:
      return state;
  }
}

// Create context
type RunSessionContextType = [RunSessionState, React.Dispatch<RunSessionAction>];
const RunSessionContext = createContext<RunSessionContextType>([
  initialState,
  () => null,
]);

// Create provider
export function RunSessionProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(runSessionReducer, initialState);

  return (
    <RunSessionContext.Provider value={[state, dispatch]}>
      {children}
    </RunSessionContext.Provider>
  );
}

// Create hook
export function useRunSession() {
  return useContext(RunSessionContext);
}

// Utility hook to get only logs
export function useRunLogs() {
  const [state] = useRunSession();
  return state.logs;
}

// Utility hook to get only network events
export function useRunNetwork() {
  const [state] = useRunSession();
  return state.network;
}

// Utility hook to get only results
export function useRunResults() {
  const [state] = useRunSession();
  return state.results;
}

// Utility hook to get only variables
export function useRunVariables() {
  const [state] = useRunSession();
  return state.variables;
}

export function useRunStepStatuses() {
  const [state] = useRunSession();
  return state.stepStatuses;
}

export function useSetRunStepStatus() {
  const [, dispatch] = useRunSession();
  return (stepId: string, status: StepStatus) =>
    dispatch({ t: 'SET_STEP_STATUS', payload: { stepId, status } });
}

export function useCurrentUrl() {
  const [state] = useRunSession();
  return state.currentUrl;
}

// Hook to initialize scenario variables
export function useInitScenarioVariables() {
  const [, dispatch] = useRunSession();
  return (variables: Variable[]) =>
    dispatch({ t: 'INIT_SCENARIO_VARIABLES', payload: variables });
}

// Hook to initialize organization variables
export function useInitOrganizationVariables() {
  const [, dispatch] = useRunSession();
  return (variables: Variable[]) =>
    dispatch({ t: 'INIT_ORGANIZATION_VARIABLES', payload: variables });
}

export function useSetCurrentUrl() {
  const [, dispatch] = useRunSession();
  return (url: string) => dispatch({ t: 'SET_CURRENT_URL', payload: url });
}

export function useUpdateVariable() {
  const [, dispatch] = useRunSession();
  return (variable: Variable) => dispatch({ t: 'VARIABLE_UPDATE', payload: variable });
}

export { runSessionReducer, initialState };
