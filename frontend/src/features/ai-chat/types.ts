import { ResultKind, ResultPayload } from "./constants/resultKinds";

export interface ChatStartResponse {
  job_id: string;
  ws_url: string;
  message?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: Date;
  actionPreview?: string;
}

export interface ChatEvent {
  event: string;
  data?: any;
  timestamp?: string;
}

export interface ChatSession {
  jobId: string;
  status: "active" | "completed" | "failed" | "cancelled";
  stepsCreated: number;
  totalTokensUsed?: number;
}

export interface AgentAction {
  type: string;
  description: string;
  details?: any;
}

export interface StepDetails {
  verb: string;
  config: {
    targetDescription?: string;
    selector?: string;
    url?: string;
    text?: string;
    value?: string;
    assertion?: string;
    confidence?: number;
    cache?: any;
    title?: string;
    selectionMethod?: string;
    waitForChange?: boolean;
    // Additional fields for other step types
    [key: string]: any;
  };
  status?: "pending" | "success" | "error";
}

// Enhanced agent message types for correlation
export interface AgentMessageBase {
  id: string;
  type: string;
  content: string;
  timestamp: string;
  metadata?: {
    icon?: string;
    duration?: string;
    status?: string;
    iteration?: number;
    tool_name?: string;
    is_exploration?: boolean;
    is_test_step?: boolean;
    is_reasoning?: boolean;
    step_number?: number;
    severity?: string;
    color?: string;
    update_parent?: boolean;
  };
  code_block?: {
    language: string;
    code: string;
  };
  expandable_details?: {
    title: string;
    content: any;
  };
  table_data?: Array<Record<string, any>>;
  step_details?: StepDetails;
}

export interface ToolCallMessage extends AgentMessageBase {
  type: "tool_call";
}

export interface ToolResultMessage extends AgentMessageBase {
  type: "tool_result";
  parent_call_id: string;
  result_kind: ResultKind;
  payload?: ResultPayload;
}

export interface ErrorMessage extends AgentMessageBase {
  type: "error";
  parent_call_id?: string;
}

export type AgentMessageType =
  | ToolCallMessage
  | ToolResultMessage
  | ErrorMessage
  | AgentMessageBase;

// Enhanced message with children for UI display
export type EnhancedAgentMessage = AgentMessageType & {
  children?: ToolResultMessage[];
  isExpanded?: boolean;
};
