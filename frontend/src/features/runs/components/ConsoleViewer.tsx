'use client';

import React from 'react';
import { ScrollArea } from '@/shared/ui';
import { cn } from '@/lib/utils';
import { AlertCircle, Info, AlertTriangle, Bug } from 'lucide-react';

interface ConsoleViewerProps {
  logs?: Array<{
    timestamp: string;
    level: 'debug' | 'info' | 'warn' | 'error';
    message: string;
    details?: any;
    stepId?: string;
    stepInfo?: {
      type: string;
      description: string;
      status: string;
    } | null;
  }>;
  timeRange?: {
    start: Date;
    end: Date;
  } | null;
  highlightedStepId?: string;
  onLogRef?: (stepId: string, index: number, element: HTMLDivElement | null) => void;
}

const levelConfig = {
  debug: {
    icon: <Bug className="w-3 h-3" />,
    color: 'text-stone-500 dark:text-stone-400',
    bgColor: 'bg-stone-100 dark:bg-stone-800'
  },
  info: {
    icon: <Info className="w-3 h-3" />,
    color: 'text-sky-600 dark:text-sky-400',
    bgColor: 'bg-sky-50 dark:bg-sky-900/20'
  },
  warn: {
    icon: <AlertTriangle className="w-3 h-3" />,
    color: 'text-amber-600 dark:text-amber-400',
    bgColor: 'bg-amber-50 dark:bg-amber-900/20'
  },
  error: {
    icon: <AlertCircle className="w-3 h-3" />,
    color: 'text-rose-600 dark:text-rose-400',
    bgColor: 'bg-rose-50 dark:bg-rose-900/20'
  },
};

export function ConsoleViewer({ logs = [], timeRange, highlightedStepId, onLogRef }: ConsoleViewerProps) {
  const filteredLogs = timeRange && logs
    ? logs.filter(log => {
        const logTime = new Date(log.timestamp);
        return logTime >= timeRange.start && logTime <= timeRange.end;
      })
    : logs;

  const formatTimestamp = (timestamp: string) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3
    });
  };

  // Helper function to parse and format messages
  const formatMessage = (message: string, level?: string): string => {
    // Remove surrounding quotes if the entire message is quoted
    if (message.startsWith('"') && message.endsWith('"') && message.length > 2) {
      message = message.slice(1, -1);
    }

    // Handle dictionary-like strings
    if (message.startsWith('[') && message.includes('"') && message.endsWith(']')) {
      try {
        // Try to parse as JSON array
        const parsed = JSON.parse(message);
        if (Array.isArray(parsed) && parsed.length === 1 && typeof parsed[0] === 'string') {
          return parsed[0];
        }
      } catch {
        // If not valid JSON, return as is
      }
    }

    // Unescape common escape sequences
    message = message.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"');

    // Special formatting for common error patterns
    if (level === 'error') {
      // Format "Failed to load resource" errors
      if (message.includes('Failed to load resource')) {
        const match = message.match(/Failed to load resource: (.+)/);
        if (match) {
          return `Failed to load resource\n${match[1]}`;
        }
      }

      // Format "Failed to fetch" errors with URLs
      if (message.includes('Failed to fetch')) {
        const match = message.match(/Failed to fetch (.+): Error: (.+)/);
        if (match) {
          const details = match[2].trim();
          // Extract URL from error details if present
          const urlMatch = details.match(/at (\d+) \((https?:\/\/[^)]+)\)/g);
          if (urlMatch) {
            const urls = urlMatch.map(u => {
              const m = u.match(/at (\d+) \((https?:\/\/[^)]+)\)/);
              return m ? `  Line ${m[1]}: ${m[2]}` : u;
            }).join('\n');
            return `Failed to fetch ${match[1]}\n${details.split('at')[0].trim()}\n\nAffected resources:\n${urls}`;
          }
          return `Failed to fetch ${match[1]}\n${details}`;
        }
      }
    }

    return message;
  };

  const formatDetails = (details: any): string => {
    if (!details) return '';

    if (typeof details === 'string') {
      return formatMessage(details);
    }

    if (Array.isArray(details)) {
      // If it's an array of strings, join them
      if (details.every(d => typeof d === 'string')) {
        return details.map((d: string) => formatMessage(d)).join('\n');
      }
    }

    // For objects and other types, pretty print
    try {
      return JSON.stringify(details, null, 2);
    } catch {
      return String(details);
    }
  };

  if (filteredLogs.length === 0) {
    return (
      <div className="h-full flex items-center justify-center bg-white dark:bg-stone-950">
        <div className="text-center text-stone-400 dark:text-stone-500">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-stone-100 dark:bg-stone-900 flex items-center justify-center">
            <Info className="w-8 h-8" />
          </div>
          <p className="font-medium text-stone-600 dark:text-stone-400">No console logs for this step</p>
          <p className="text-sm mt-1 text-stone-400 dark:text-stone-500">Console output will appear here when available</p>
        </div>
      </div>
    );
  }

  // Track which logs are the first for each step
  const firstLogForStep = new Map<string, number>();
  filteredLogs.forEach((log, index) => {
    if (log.stepId && !firstLogForStep.has(log.stepId)) {
      firstLogForStep.set(log.stepId, index);
    }
  });

  return (
    <ScrollArea className="h-full bg-white dark:bg-stone-950">
      <div className="p-4 font-mono text-xs space-y-2">
        {filteredLogs.map((log, index) => {
          const config = levelConfig[log.level] || levelConfig.info;
          const isHighlighted = highlightedStepId && log.stepId === highlightedStepId;
          const isFirstForStep = log.stepId && firstLogForStep.get(log.stepId) === index;
          const isError = log.level === 'error';

          return (
            <div
              key={index}
              ref={(el) => {
                if (log.stepId && isFirstForStep && onLogRef) {
                  onLogRef(log.stepId, index, el);
                }
              }}
              className={cn(
                "flex items-start gap-3 py-2.5 px-3.5 rounded-lg relative border transition-all",
                isError ? "border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20" :
                "border-transparent hover:border-stone-200 dark:hover:border-stone-800",
                "hover:bg-stone-50 dark:hover:bg-stone-900/50",
                isHighlighted && "bg-blue-50 dark:bg-blue-900/20 ring-1 ring-blue-200 dark:ring-blue-800"
              )}
            >
              {/* Step indicator for first log of each step */}
              {isFirstForStep && log.stepInfo && (
                <div className="absolute -left-4 top-0 bottom-0 w-1 bg-blue-400 dark:bg-blue-600 rounded-r" />
              )}

              {/* Timestamp */}
              <span className="text-stone-400 dark:text-stone-600 flex-shrink-0 text-[11px] select-none font-normal">
                {formatTimestamp(log.timestamp)}
              </span>

              {/* Step info badge */}
              {log.stepInfo && (
                <span className={cn(
                  "text-[10px] px-1.5 py-0.5 rounded font-medium flex-shrink-0",
                  log.stepInfo.status === 'failed'
                    ? "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-400"
                    : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                )}>
                  {log.stepInfo.type}
                </span>
              )}

              {/* Level Icon */}
              <span className={cn("flex-shrink-0 mt-0.5", config.color)}>
                {config.icon}
              </span>

              {/* Message */}
              <div className="flex-1 min-w-0">
                <pre className={cn("whitespace-pre-wrap break-all",
                  log.level === 'error' && "text-rose-600 dark:text-rose-400",
                  log.level === 'warn' && "text-amber-600 dark:text-amber-400",
                  log.level === 'info' && "text-stone-700 dark:text-stone-300",
                  log.level === 'debug' && "text-stone-500"
                )}>
                  {formatMessage(log.message, log.level)}
                </pre>

                {/* Details if any */}
                {log.details && (
                  <div className="mt-2 p-3 bg-stone-50 dark:bg-stone-900/50 rounded-md border border-stone-200 dark:border-stone-800">
                    <pre className="text-stone-600 dark:text-stone-400 text-[11px] whitespace-pre-wrap font-mono">
                      {formatDetails(log.details)}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </ScrollArea>
  );
}
