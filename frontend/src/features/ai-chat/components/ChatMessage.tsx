"use client";

import React from "react";
import ReactMarkdown from "react-markdown";
import { ChatMessage as ChatMessageType } from "../types";

interface ChatMessageProps {
  message: ChatMessageType;
  showRolePrefix?: boolean;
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

export default function ChatMessage({ message }: ChatMessageProps) {
  // const isUser = message.role === "user";

  return (
    <div className="mb-4">
      {/* Message content */}
      <div className="text-sm">
        <div className="prose prose-sm dark:prose-invert max-w-none">
          <ReactMarkdown components={markdownComponents}>
            {message.content}
          </ReactMarkdown>
        </div>

        {/* Action preview */}
        {message.actionPreview && (
          <div className="mt-1 text-sm text-muted-foreground">
            {message.actionPreview}
          </div>
        )}
      </div>
    </div>
  );
}
