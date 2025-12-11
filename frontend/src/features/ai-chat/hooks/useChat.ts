import { useState, useRef, useCallback, useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { v4 as uuid } from 'uuid';
import { ChatMessage, ChatEvent, ChatStartResponse, AgentMessageType, EnhancedAgentMessage, ToolResultMessage } from "../types";
import { startChatSession } from "../api";
import { buildWsUrl } from "@/lib/utils";

interface StepMeta {
  type: string;
  initialPayload?: Record<string, any>;
}

export function useChat(studioSessionId: string, testId?: number, onAddStep?: (stepMeta: StepMeta) => void) {
  const [messages, setMessages] = useState<(ChatMessage | EnhancedAgentMessage)[]>([]);
  const messageMapRef = useRef<Map<string, EnhancedAgentMessage>>(new Map());
  const [deferredChildren, setDeferredChildren] = useState<Map<string, ToolResultMessage[]>>(new Map());
  const [isConnected, setIsConnected] = useState(false);
  const [isAgentTyping, setIsAgentTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const messageIdCounter = useRef(0);

  const addMessage = useCallback((message: ChatMessage) => {
    setMessages(prev => [...prev, message]);
  }, []);

  // Process agent message and handle correlation
  const processAgentMessage = useCallback((data: AgentMessageType) => {
    const enhancedMessage: EnhancedAgentMessage = {
      ...data,
      children: [],
      isExpanded: false,
    };

    // Handle tool_result correlation
    if (data.type === "tool_result" && "parent_call_id" in data) {
      // Check if this should update the parent message (for test steps or exploration tools)
      if (data.metadata?.update_parent && (data.metadata?.is_test_step || data.metadata?.is_exploration) && data.step_details) {
        // Update the parent message's step_details with the new status
        setMessages(prev => prev.map(msg => {
          if ('id' in msg && msg.id === data.parent_call_id) {
            return {
              ...msg,
              step_details: data.step_details
            };
          }
          return msg;
        }));

        // Don't add this as a separate message
        return;
      }

      const parentMessage = messageMapRef.current.get(data.parent_call_id);
      if (parentMessage) {
        // Add this result as a child of the parent tool_call
        parentMessage.children = [...(parentMessage.children || []), data as ToolResultMessage];

        // Update the map
        messageMapRef.current.set(data.parent_call_id, parentMessage);

        // Update messages array to reflect children count
        setMessages(prev => prev.map(msg => {
          if ('id' in msg && msg.id === data.parent_call_id) {
            return { ...parentMessage };
          }
          return msg;
        }));

        // Don't add tool_result to main message list - it's now a child
        return;
      } else {
        // Store in deferred children map
        setDeferredChildren(prev => {
          const updated = new Map(prev);
          const existing = updated.get(data.parent_call_id) || [];
          updated.set(data.parent_call_id, [...existing, data as ToolResultMessage]);
          return updated;
        });
        // Still skip from main list - will be added when parent arrives
        return;
      }
    }

    // Check if this message has deferred children waiting for it
    const waitingChildren = deferredChildren.get(data.id);
    if (waitingChildren && waitingChildren.length > 0) {
      enhancedMessage.children = waitingChildren;
      // Clear deferred children
      setDeferredChildren(prev => {
        const updated = new Map(prev);
        updated.delete(data.id);
        return updated;
      });
    }

    // Add to message map for future correlation
    messageMapRef.current.set(data.id, enhancedMessage);

    // Add to message list
    setMessages(prev => [...prev, enhancedMessage]);
  }, [deferredChildren, setMessages]);

  const handleChatEvent = useCallback((event: ChatEvent) => {
    switch (event.event) {
      case "agent_message":
        // Check if this is a unified message from test generator
        if (event.data && event.data.type) {
          processAgentMessage(event.data);
        } else {
          // Fallback for regular messages
          addMessage({
            id: `msg-${++messageIdCounter.current}`,
            role: "assistant",
            content: event.data?.content || "",
            timestamp: new Date(),
          });
        }
        setIsAgentTyping(false);
        break;

      case "reasoning":
      case "tool_call":
      case "tool_result":
      case "text":
      case "error":
        // Direct agent messages (not wrapped)
        if (event.data) {
          processAgentMessage({
            ...event.data,
            type: event.event, // Use event type as message type
          });
        }
        setIsAgentTyping(false);
        break;

      case "agent_thinking":
        setIsAgentTyping(true);
        break;

      case "step_added":
        // Handle step added events - convert AI step to Studio format
        const aiStep = event.data?.step;

        if (aiStep && onAddStep) {
          // Transform AI step to Studio format with required fields
          const studioStep = {
            ...aiStep,                          // All AI fields
            id: aiStep.id || uuid(),            // Ensure ID exists
            schema: '1.0.0',                    // Add required schema
            description: aiStep.description || '' // Default description
          };

          // Call Studio's handleAddStep via the provided callback
          const stepMeta = {
            type: studioStep.type,
            initialPayload: studioStep
          };

          try {
            onAddStep(stepMeta);
          } catch (error) {
            console.error('[useChat] Error calling onAddStep:', error);
          }
        }
        break;

      case "runner_status":
        // TODO: Handle runner status if needed
        break;

      case "chat_complete":
        // TODO: Handle chat completion
        break;

      default:
        break;
    }
  }, [addMessage, onAddStep, processAgentMessage]);

  const sendMessage = useCallback((text: string) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError("Not connected to chat");
      return;
    }

    // Add user message to UI immediately
    const userMessage: ChatMessage = {
      id: `msg-${++messageIdCounter.current}`,
      role: "user",
      content: text,
      timestamp: new Date(),
    };
    addMessage(userMessage);

    // Send to server
    wsRef.current.send(
      JSON.stringify({
        type: "user_message",
        text: text,
        context: {
          testId,
          studioSessionId,
        },
      })
    );
  }, [testId, studioSessionId, addMessage]);

  const toggleMessageExpanded = useCallback((messageId: string) => {
    setMessages(prevMessages => prevMessages.map(msg => {
      if ('id' in msg && msg.id === messageId) {
        const message = msg as EnhancedAgentMessage;
        const updatedMessage = { ...message, isExpanded: !message.isExpanded };
        messageMapRef.current.set(messageId, updatedMessage);
        return updatedMessage;
      }
      return msg;
    }));
  }, []);

  const stopChat = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.send(JSON.stringify({ type: "stop" }));
      wsRef.current.close();
      wsRef.current = null;
    }
    setIsConnected(false);
  }, []);

  const connectWebSocket = useCallback((wsUrl: string) => {
    try {
      // Build full WebSocket URL with correct API host
      const fullUrl = buildWsUrl(wsUrl);

      const ws = new WebSocket(fullUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setIsConnected(true);
        setError(null);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          handleChatEvent(data);
        } catch (err) {
          console.error("[useChat] Failed to parse WebSocket message:", err);
          console.error("[useChat] Raw message that failed:", event.data);
        }
      };

      ws.onerror = (error) => {
        console.error("[useChat] WebSocket error:", error);
        setError("Connection error");
      };

      ws.onclose = () => {
        setIsConnected(false);
        wsRef.current = null;
      };
    } catch (err) {
      console.error("Failed to connect WebSocket:", err);
      setError("Failed to connect to chat");
    }
  }, [handleChatEvent]);

  // Start chat session mutation
  const startChatMutation = useMutation({
    mutationFn: () => {
      return startChatSession({
        studio_session_id: studioSessionId,
        test_id: testId,
      });
    },
    onSuccess: (data: ChatStartResponse) => {
      setJobId(data.job_id);
      connectWebSocket(data.ws_url);
    },
    onError: (error: any) => {
      console.error('[useChat] Failed to start chat session:', error);
      setError(error.message || "Failed to start chat session");
    },
  });

  const startChat = useCallback(() => {
    if (!jobId) {
      startChatMutation.mutate();
    }
  }, [jobId, startChatMutation]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  return {
    messages,
    isConnected,
    isAgentTyping,
    error,
    jobId,
    sendMessage,
    startChat,
    stopChat,
    toggleMessageExpanded,
  };
}
