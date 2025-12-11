"use client";

import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import { cn } from "@/lib/utils";
import { EnhancedAgentMessage } from "../types";
import ToolResultViewer from "./ToolResultViewer";
import TestStepDisplay from "./TestStepDisplay";

interface CodeBlockProps {
  language: string;
  code: string;
}

interface AgentMessageProps {
  message: EnhancedAgentMessage;
  onToggleExpanded?: (messageId: string) => void;
  isFirstInSequence?: boolean;
  previousMessage?: any;
}

function CodeBlock({ language, code }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative group rounded-md border border-gray-200 dark:border-zinc-700 overflow-hidden my-2">
      <div className="bg-gray-50 dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-700 px-3 py-2">
        <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
          {language === "javascript" ? "Code" : language}
        </span>
      </div>
      <div className="relative">
        <button
          onClick={handleCopy}
          className="absolute top-3 right-3 z-10 px-2 py-1 text-xs rounded bg-gray-50 hover:bg-gray-100 dark:bg-zinc-800 dark:hover:bg-zinc-700 transition-colors border border-gray-200 dark:border-zinc-700"
          title="Copy code"
        >
          {copied ? "Copied" : "Copy"}
        </button>
        <pre className="p-3 text-xs overflow-x-auto bg-white dark:bg-zinc-950">
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
}

// Simple markdown components for clean rendering
const markdownComponents = {
  // Keep paragraphs simple
  p: ({ children }: any) => <p className="mb-2">{children}</p>,
  // Simple code styling
  code: ({ inline, children }: any) =>
    inline ? (
      <code className="px-1 py-0.5 bg-gray-100 dark:bg-gray-800 rounded text-xs">
        {children}
      </code>
    ) : (
      <code className="block p-2 bg-gray-100 dark:bg-gray-800 rounded text-xs overflow-x-auto">
        {children}
      </code>
    ),
  // Clean list styling
  ul: ({ children }: any) => <ul className="list-disc list-inside mb-2">{children}</ul>,
  ol: ({ children }: any) => <ol className="list-decimal list-inside mb-2">{children}</ol>,
  // Simple link styling
  a: ({ href, children }: any) => (
    <a href={href} className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
};

export default function AgentMessage({
  message,
  onToggleExpanded,
  previousMessage,
}: AgentMessageProps) {
  // Check if this is an automatic GET_PAGE_INFO after navigation
  const isAutomaticPageInfo = () => {
    // Only hide GET_PAGE_INFO exploration calls that are automatic follow-ups to navigation
    // We still want to show GET_PAGE_INFO when it's explicitly called by the user/agent
    if (message.type === "tool_call" && message.metadata?.is_exploration && message.step_details?.verb === "GET_PAGE_INFO") {
      // Check if previous message was a navigation-inducing action
      if (previousMessage) {
        // Handle wrapped messages
        const prevMsg = previousMessage.data || previousMessage;

        // Check for navigation detection result (this is the intermediate message after navigation)
        if (prevMsg.type === "tool_result" && prevMsg.result_kind === "navigation_detected") {
          return true;
        }

        // Check for tool calls that cause navigation
        if (prevMsg.type === "tool_call" && prevMsg.step_details) {
          const prevVerb = prevMsg.step_details.verb;
          const navigationVerbs = ["CLICK", "NAVIGATE", "GOTO", "RELOAD", "BROWSER_BACK", "BROWSER_FORWARD", "SUBMIT"];

          // Check if it was a navigation action or a test step click (not exploration click)
          const isPrevNavigation = navigationVerbs.includes(prevVerb) ||
            (prevVerb === "CLICK" && !prevMsg.metadata?.is_exploration);

          return isPrevNavigation;
        }
      }
    }
    return false;
  };

  // Hide automatic GET_PAGE_INFO calls
  if (isAutomaticPageInfo()) {
    return null;
  }

  const hasChildren = message.children && message.children.length > 0;
  const isExpanded = message.isExpanded || false;

  const isCompact = ["tool_call", "tool_result", "reasoning", "error"].includes(
    message.type
  );

  // Handle error messages specially
  if (message.type === "error") {
    return (
      <div className="mb-4">
        {/* <div className="text-sm text-red-600 dark:text-red-400">
          <span className="text-xs">⚠</span> {message.content}
        </div> */}

        {/* Step details or code block */}
        {message.step_details ? (
          <TestStepDisplay
            stepDetails={message.step_details}
            isExecuting={message.metadata?.status === "pending"}
            screenshotData={
              message.step_details.verb === "SCREENSHOT" && message.children
                ? (() => {
                    const result = message.children.find(child =>
                      child.type === "tool_result" && child.result_kind === "screenshot"
                    );
                    return result?.payload && 'screenshot' in result.payload
                      ? (result.payload as any).screenshot
                      : undefined;
                  })()
                : undefined
            }
          />
        ) : message.code_block ? (
          <div className="mt-2">
            <CodeBlock {...message.code_block} />
          </div>
        ) : null}
      </div>
    );
  }

  // Handle tool_call messages specially
  if (message.type === "tool_call") {
    // For test steps and exploration tools with step_details, show only the TestStepDisplay
    if ((message.metadata?.is_test_step || message.metadata?.is_exploration) && message.step_details) {
      // Extract screenshot data from children if this is a SCREENSHOT step
      let screenshotData: string | undefined;
      if (message.step_details.verb === "SCREENSHOT" && message.children) {
        const screenshotResult = message.children.find(child =>
          child.type === "tool_result" && child.result_kind === "screenshot"
        );
        if (screenshotResult?.payload && 'screenshot' in screenshotResult.payload) {
          screenshotData = (screenshotResult.payload as any).screenshot;
        }
      }

      return (
        <div className="mb-4">
          <TestStepDisplay
            stepDetails={message.step_details}
            isExecuting={message.step_details.status === "pending"}
            isExploration={message.metadata?.is_exploration}
            screenshotData={screenshotData}
          />
        </div>
      );
    }

    // For non-test steps, show the expandable UI
    return (
      <div className="mb-4">
        <div className="space-y-2">
          <div>
            <div
              className={cn(
                "cursor-pointer select-none",
                hasChildren && "hover:text-gray-600 dark:hover:text-gray-300"
              )}
              onClick={() => hasChildren && onToggleExpanded?.(message.id)}
            >
              <div className="flex items-center gap-2 flex-1">
                {/* <span className="text-xs leading-5 text-neutral-500 font-medium transition-colors">
                  <span className="text-neutral-400">→</span> {hasChildren && (isExpanded ? "▼" : "▶")} {message.content}
                </span> */}
                {message.metadata?.duration && (
                  <span className="text-xs text-neutral-400">
                    ({message.metadata.duration})
                  </span>
                )}
                {hasChildren && (
                  <span className="text-xs text-neutral-400 bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded">
                    {message.children!.length}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Step details or code block */}
        {message.step_details ? (
          <TestStepDisplay
            stepDetails={message.step_details}
            isExecuting={message.metadata?.status === "pending"}
            screenshotData={
              message.step_details.verb === "SCREENSHOT" && message.children
                ? (() => {
                    const result = message.children.find(child =>
                      child.type === "tool_result" && child.result_kind === "screenshot"
                    );
                    return result?.payload && 'screenshot' in result.payload
                      ? (result.payload as any).screenshot
                      : undefined;
                  })()
                : undefined
            }
          />
        ) : message.code_block ? (
          <div className="mt-2">
            <CodeBlock {...message.code_block} />
          </div>
        ) : null}

        {/* Show children tool results when expanded */}
        {isExpanded && hasChildren && (
          <div className="mt-2 ml-4 space-y-2">
            {message.children!.map((childMessage) => (
              <ToolResultViewer key={childMessage.id} message={childMessage} />
            ))}
          </div>
        )}
      </div>
    );
  }

  // Handle compact messages (non-tool_call)
  if (isCompact) {
    return (
      <div className="mb-4">
        <div className="space-y-2">
          <div>
            <div className="flex items-center select-none">
              <div className="flex items-center gap-2 flex-1">
                <span className="text-xs leading-5 text-neutral-500 font-medium">
                  <span className="text-neutral-400">→</span> {message.content}
                </span>
                {message.metadata?.duration && (
                  <span className="text-xs text-neutral-400">
                    ({message.metadata.duration})
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Step details or code block */}
        {message.step_details ? (
          <TestStepDisplay
            stepDetails={message.step_details}
            isExecuting={message.metadata?.status === "pending"}
            screenshotData={
              message.step_details.verb === "SCREENSHOT" && message.children
                ? (() => {
                    const result = message.children.find(child =>
                      child.type === "tool_result" && child.result_kind === "screenshot"
                    );
                    return result?.payload && 'screenshot' in result.payload
                      ? (result.payload as any).screenshot
                      : undefined;
                  })()
                : undefined
            }
          />
        ) : message.code_block ? (
          <div className="mt-2">
            <CodeBlock {...message.code_block} />
          </div>
        ) : null}

        {/* Expandable details (for non-correlated messages) */}
        {message.expandable_details && (
          <div className="mt-2 ml-4 p-3 bg-gray-50 dark:bg-gray-900 rounded-md">
            <h4 className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-2">
              {message.expandable_details.title}
            </h4>
            <pre className="text-xs text-gray-600 dark:text-gray-400 whitespace-pre-wrap">
              {typeof message.expandable_details.content === "string"
                ? message.expandable_details.content
                : JSON.stringify(message.expandable_details.content, null, 2)}
            </pre>
          </div>
        )}
      </div>
    );
  }

  // Regular message display - now with markdown support
  return (
    <div className="mb-4">

      <div className="prose prose-sm dark:prose-invert max-w-none">
        <ReactMarkdown components={markdownComponents}>
          {message.content}
        </ReactMarkdown>
      </div>

      {/* Code block if present */}
      {message.code_block && (
        <div className="mt-2">
          <CodeBlock {...message.code_block} />
        </div>
      )}
    </div>
  );
}
