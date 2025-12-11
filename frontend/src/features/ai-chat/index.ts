// Export components (avoid ChatMessage conflict with types)
export { ChatInterface, ChatHeader, AgentMessage, ToolResultViewer } from "./components";
export { default as ChatMessageComponent } from "./components/ChatMessage";

// Export hooks
export * from "./hooks";

// Export types
export type {
  ChatMessage,
  ChatEvent,
  ChatStartResponse,
  ChatSession,
  AgentAction,
  StepDetails,
  AgentMessageBase,
  ToolCallMessage,
  ToolResultMessage,
  ErrorMessage,
  AgentMessageType,
  EnhancedAgentMessage
} from "./types";

// Export API
export * from "./api";
