"use client";

import React, { useState, useRef, useEffect } from "react";
import { Send, Loader2 } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { ScrollArea, Textarea } from "@/shared/ui";
import { useChat } from "../hooks/useChat";
import ChatMessage from "./ChatMessage";
import ChatHeader from "./ChatHeader";
import AgentMessage from "./AgentMessage";
import KeystoneBasicLoader from "@/shared/ui/loader";

interface StepMeta {
  type: string;
  initialPayload?: Record<string, any>;
}

interface ChatInterfaceProps {
  studioSessionId: string;
  testId?: number;
  onClose?: () => void;
  onAddStep?: (stepMeta: StepMeta) => void;
}

export default function ChatInterface({
  studioSessionId,
  testId,
  onClose,
  onAddStep,
}: ChatInterfaceProps) {
  const [message, setMessage] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const {
    messages,
    isConnected,
    isAgentTyping,
    sendMessage,
    startChat,
    stopChat,
    toggleMessageExpanded,
  } = useChat(studioSessionId, testId, onAddStep);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Removed auto-focus to prevent blocking browser interactions
  // useEffect(() => {
  //   inputRef.current?.focus();
  // }, []);

  // Start chat session on mount
  useEffect(() => {
    startChat();
    return () => {
      stopChat();
    };
  }, [studioSessionId, testId]);

  const handleSend = () => {
    if (!message.trim() || !isConnected) return;

    sendMessage(message);
    setMessage("");
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Sticky header */}
      <div className="sticky top-0 z-10 bg-background border-b">
        <ChatHeader onClose={onClose} isConnected={isConnected} />
      </div>

      <ScrollArea className="flex-1 p-4">
        <div className="space-y-4">
          {/* Welcome message */}
          {messages.length === 0 && (
            <div className="text-center py-8">
              <h3 className="text-lg font-semibold mb-2">AI Assistant</h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                I can help you build test automation scripts. Just tell me what
                you&apos;d like to test!
              </p>
            </div>
          )}

          {/* Messages */}
          {messages.map((msg: any, index: number) => {
            // Check if this error should be hidden (duplicate right after parent)
            if (msg.type === 'error' && msg.parent_call_id && index > 0) {
              const prevMsg = messages[index - 1];
              if (prevMsg.id === msg.parent_call_id) {
                // Skip rendering this error as it's already shown in the parent
                return null;
              }
            }

            // Check if previous message was also from AI
            const prevMessage = index > 0 ? messages[index - 1] : null;

            // Determine if this is the first message in an AI sequence
            let isFirstInAISequence = true;
            if (prevMessage) {
              // If previous was a user message, this is first in AI sequence
              if ('role' in prevMessage && prevMessage.role === 'user') {
                isFirstInAISequence = true;
              }
              // If previous was an agent message (tool call, error, etc), not first
              else if ('type' in prevMessage && prevMessage.type) {
                isFirstInAISequence = false;
              }
              // If previous was a wrapped agent message, not first
              else if ('type' in prevMessage && prevMessage.type === 'agent_message' && 'data' in prevMessage) {
                isFirstInAISequence = false;
              }
            }

            // Determine if we should show a divider
            let shouldShowDivider = false;
            if (index > 0) {
              const currentIsUser = 'role' in msg && msg.role === 'user';
              const prevIsUser = prevMessage && 'role' in prevMessage && prevMessage.role === 'user';

              // Only show divider when transitioning between user and AI messages
              if (currentIsUser !== prevIsUser) {
                shouldShowDivider = true;
              }
            }

            return (
              <React.Fragment key={msg.id || `msg-${index}`}>
                {shouldShowDivider && (
                  <div className="my-4 border-t border-gray-200 dark:border-gray-800" />
                )}

                {/* Check if this is an agent message (from test generator) */}
                {('type' in msg && msg.type === "agent_message" && 'data' in msg && msg.data) ? (
                  <AgentMessage
                    message={msg.data}
                    onToggleExpanded={toggleMessageExpanded}
                    isFirstInSequence={isFirstInAISequence}
                    previousMessage={prevMessage}
                  />
                ) : ("type" in msg && "metadata" in msg) ? (
                  <AgentMessage
                    message={msg}
                    onToggleExpanded={toggleMessageExpanded}
                    isFirstInSequence={isFirstInAISequence}
                    previousMessage={prevMessage}
                  />
                ) : (
                  <ChatMessage message={msg} showRolePrefix={isFirstInAISequence} />
                )}
              </React.Fragment>
            );
          })}

          {/* Agent typing indicator */}
          {isAgentTyping && (
            <div className="text-sm flex justify-start text-muted-foreground">
              <KeystoneBasicLoader size={30} />
              {/* <div className="flex space-x-1">
                <div className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-bounce" />
                <div className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-bounce [animation-delay:0.2s]" />
                <div className="w-2 h-2 bg-muted-foreground/50 rounded-full animate-bounce [animation-delay:0.4s]" />
              </div> */}
            </div>
          )}

          {/* Error message */}
          {/* {error && (
            <div className="bg-destructive/10 text-destructive px-4 py-2 rounded-lg text-sm">
              {error}
            </div>
          )} */}

          <div ref={messagesEndRef} />
        </div>
      </ScrollArea>

      {/* Sticky input area */}
      <div className="sticky bottom-0 border-t p-4 bg-background z-10">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex gap-2"
        >
          <Textarea
            ref={inputRef}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
            }}
            onKeyPress={handleKeyPress}
            placeholder="Type a message..."
            disabled={!isConnected}
            className="flex-1"

          />
          <Button
            type="submit"
            size="icon"
            disabled={!message.trim() || !isConnected}
          >
            {isConnected ? (
              <Send className="w-4 h-4" />
            ) : (
              <Loader2 className="w-4 h-4 animate-spin" />
            )}
          </Button>
        </form>
        {/* Connection status */}
        {!isConnected && (
          <p className="text-xs text-muted-foreground mt-2">
            Connecting to AI assistant...
          </p>
        )}
      </div>
    </div>
  );
}
