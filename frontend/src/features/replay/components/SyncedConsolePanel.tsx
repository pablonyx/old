'use client';

import React, { useMemo } from 'react';
import { Terminal, AlertTriangle, Info, XCircle, Bug, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@shared/ui/badge';
import { ScrollArea } from '@shared/ui/scroll-area';
import type { ReplayTimeline, TimelineEntry } from '@/generated';

interface SyncedConsolePanelProps {
  timeline: ReplayTimeline;
  currentFrame: number;
}

interface ConsoleEvent {
  frameNumber: number;
  timestamp: number;
  level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  message: string;
  args?: any[];
  source?: string;
  line?: number;
  column?: number;
  stackTrace?: string;
}

const getLevelIcon = (level: string) => {
  switch (level.toLowerCase()) {
    case 'error':
      return <XCircle className="h-4 w-4 text-red-500" />;
    case 'warn':
      return <AlertTriangle className="h-4 w-4 text-yellow-500" />;
    case 'info':
      return <Info className="h-4 w-4 text-blue-500" />;
    case 'debug':
      return <Bug className="h-4 w-4 text-purple-500" />;
    default:
      return <Terminal className="h-4 w-4 text-gray-500" />;
  }
};

const getLevelColor = (level: string) => {
  switch (level.toLowerCase()) {
    case 'error':
      return 'bg-red-50 border-red-200 text-red-900';
    case 'warn':
      return 'bg-yellow-50 border-yellow-200 text-yellow-900';
    case 'info':
      return 'bg-blue-50 border-blue-200 text-blue-900';
    case 'debug':
      return 'bg-purple-50 border-purple-200 text-purple-900';
    default:
      return 'bg-gray-50 border-gray-200 text-gray-900';
  }
};

const getLevelBadgeColor = (level: string) => {
  switch (level.toLowerCase()) {
    case 'error':
      return 'bg-red-100 text-red-800';
    case 'warn':
      return 'bg-yellow-100 text-yellow-800';
    case 'info':
      return 'bg-blue-100 text-blue-800';
    case 'debug':
      return 'bg-purple-100 text-purple-800';
    default:
      return 'bg-gray-100 text-gray-800';
  }
};

const formatConsoleMessage = (message: string, args?: any[]) => {
  let formattedMessage = message;

  if (args && args.length > 0) {
    // Simple argument interpolation for common patterns
    args.forEach((arg, index) => {
      const placeholder = `%${index + 1}`;
      if (formattedMessage.includes(placeholder)) {
        formattedMessage = formattedMessage.replace(placeholder, String(arg));
      } else if (index === 0 && formattedMessage.includes('%s')) {
        formattedMessage = formattedMessage.replace('%s', String(arg));
      }
    });

    // If args weren't interpolated, append them
    if (args.some(arg => !formattedMessage.includes(String(arg)))) {
      const argString = args.map(arg =>
        typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg)
      ).join(' ');
      formattedMessage += ' ' + argString;
    }
  }

  return formattedMessage;
};

export const SyncedConsolePanel: React.FC<SyncedConsolePanelProps> = ({
  timeline,
  currentFrame
}) => {
  // Extract and filter console events up to current frame
  const consoleEvents: ConsoleEvent[] = useMemo(() => {
    const events: ConsoleEvent[] = [];

    timeline.entries.forEach((entry: TimelineEntry) => {
      if (entry.type === 'console' && entry.frameNumber <= currentFrame) {
        // Parse console event data
        const data = entry.data;
        events.push({
          frameNumber: entry.frameNumber,
          timestamp: entry.timestamp,
          level: data.level || 'log',
          message: data.message || '',
          args: data.args,
          source: data.source,
          line: data.line,
          column: data.column,
          stackTrace: data.stackTrace,
        });
      }
    });

    // Sort by timestamp (most recent first for replay view)
    return events.sort((a, b) => b.timestamp - a.timestamp);
  }, [timeline, currentFrame]);

  const totalLogs = consoleEvents.length;
  const errorCount = consoleEvents.filter(e => e.level === 'error').length;
  const warnCount = consoleEvents.filter(e => e.level === 'warn').length;

  return (
    <div className="h-full flex flex-col bg-white">
      {/* Header with stats */}
      <div className="p-4 border-b bg-gray-50">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Terminal className="h-4 w-4 text-gray-600" />
            <h3 className="text-sm font-medium text-gray-900">Console Logs</h3>
          </div>
          <div className="flex items-center space-x-4 text-xs text-gray-500">
            <span>{totalLogs} messages</span>
            {errorCount > 0 && (
              <span className="text-red-600">{errorCount} errors</span>
            )}
            {warnCount > 0 && (
              <span className="text-yellow-600">{warnCount} warnings</span>
            )}
          </div>
        </div>
      </div>

      {/* Console events list */}
      <ScrollArea className="flex-1">
        {consoleEvents.length === 0 ? (
          <div className="flex items-center justify-center h-32 text-gray-500">
            <div className="text-center">
              <Terminal className="h-8 w-8 mx-auto mb-2 text-gray-400" />
              <p className="text-sm">No console output</p>
              <p className="text-xs text-gray-400 mt-1">
                Frame {currentFrame}
              </p>
            </div>
          </div>
        ) : (
          <div className="font-mono text-sm">
            {consoleEvents.map((event, index) => {
              const isRecent = event.frameNumber === currentFrame;
              const formattedMessage = formatConsoleMessage(event.message, event.args);

              return (
                <div
                  key={index}
                  className={cn(
                    'border-l-4 px-4 py-3 border-b border-gray-100 transition-all duration-200',
                    getLevelColor(event.level),
                    isRecent && 'ring-2 ring-blue-500 ring-offset-1 ring-inset'
                  )}
                >
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex items-center space-x-2">
                      {getLevelIcon(event.level)}
                      <Badge
                        variant="secondary"
                        className={cn('text-xs px-2 py-0.5 font-mono uppercase', getLevelBadgeColor(event.level))}
                      >
                        {event.level}
                      </Badge>
                      <div className="flex items-center space-x-1 text-xs text-gray-500">
                        <Clock className="h-3 w-3" />
                        <span>Frame {event.frameNumber}</span>
                      </div>
                    </div>

                    {event.source && (
                      <div className="text-xs text-gray-500 font-mono">
                        {event.source}
                        {event.line && (
                          <span>:{event.line}</span>
                        )}
                        {event.column && (
                          <span>:{event.column}</span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="text-gray-900 whitespace-pre-wrap break-words">
                      {formattedMessage}
                    </div>

                    {event.stackTrace && (
                      <details className="text-xs text-gray-600">
                        <summary className="cursor-pointer text-gray-500 hover:text-gray-700">
                          Stack trace
                        </summary>
                        <pre className="mt-2 p-2 bg-gray-100 rounded text-xs overflow-x-auto whitespace-pre-wrap">
                          {event.stackTrace}
                        </pre>
                      </details>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </ScrollArea>

      {/* Frame indicator */}
      <div className="px-4 py-2 border-t bg-gray-50 text-xs text-gray-500">
        Showing console output up to frame {currentFrame}
      </div>
    </div>
  );
};
