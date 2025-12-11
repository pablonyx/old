'use client';

import React, { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { Card } from '@/shared/ui';
import {
  NLExecutionEvent,
  NLToolCallEvent,
  isAgentThinkingEvent,
  isToolCallEvent,
  isToolResultEvent,
  isStepCreatedEvent,
  isExecutionCompletedEvent,
  formatEventTime,
} from '@/types/nl-execution';
import { NLThoughtDisplay } from './NLThoughtDisplay';
import { NLActionDisplay } from './NLActionDisplay';
import { AlertCircle, CheckCircle2, Loader2, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';

interface NLExecutionPanelProps {
  events: NLExecutionEvent[];
  isConnected: boolean;
  className?: string;
}

export function NLExecutionPanel({ events, isConnected, className }: NLExecutionPanelProps) {
  const [isCollapsed, setIsCollapsed] = React.useState(false);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const autoScrollRef = React.useRef(true);

  // Group events by type for analysis
  const { thoughts, actions, currentAction, currentActionDescription, isComplete, summary, lastIteration } = useMemo(() => {
    const thoughtEvents: NLExecutionEvent[] = [];
    const actionEvents: NLExecutionEvent[] = [];
    let currentTool: NLToolCallEvent | null = null;
    let executionComplete = false;
    let completionSummary = '';
    let currentIteration = 1;

    events.forEach((event) => {
      if (isAgentThinkingEvent(event)) {
        thoughtEvents.push(event);
        currentIteration = event.iteration || currentIteration;
      } else if (isToolCallEvent(event)) {
        currentTool = event;
        actionEvents.push(event);
      } else if (isToolResultEvent(event)) {
        currentTool = null;
        actionEvents.push(event);
      } else if (isStepCreatedEvent(event)) {
        actionEvents.push(event);
      } else if (isExecutionCompletedEvent(event)) {
        executionComplete = true;
        completionSummary = event.summary;
      }
    });

    return {
      thoughts: thoughtEvents,
      actions: actionEvents,
      currentAction: currentTool,
      currentActionDescription: currentTool ? (currentTool as NLToolCallEvent).description : '',
      isComplete: executionComplete,
      summary: completionSummary,
      lastIteration: currentIteration,
    };
  }, [events]);

  // Auto-scroll to bottom when new events arrive
  React.useEffect(() => {
    if (autoScrollRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [events]);

  // Handle manual scroll
  const handleScroll = React.useCallback(() => {
    if (!scrollRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    const isAtBottom = scrollHeight - scrollTop - clientHeight < 50;
    autoScrollRef.current = isAtBottom;
  }, []);

  const getStatusIcon = () => {
    if (!isConnected) return <AlertCircle className="h-4 w-4 text-orange-500" />;
    if (isComplete) return <CheckCircle2 className="h-4 w-4 text-green-500" />;
    return <Loader2 className="h-4 w-4 animate-spin text-blue-500" />;
  };

  const getStatusText = () => {
    if (!isConnected) return 'Disconnected';
    if (isComplete) return 'Completed';
    if (currentAction) return 'Executing...';
    return 'Running';
  };

  return (
    <Card className={cn('flex flex-col h-full', className)}>
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b">
        <div className="flex items-center gap-3">
          <Sparkles className="h-5 w-5 text-purple-500" />
          <h3 className="font-semibold">AI Agent Execution</h3>
          <div className="flex items-center gap-2 text-sm">
            {getStatusIcon()}
            <span className="text-muted-foreground">{getStatusText()}</span>
          </div>
        </div>
        <button
          onClick={() => setIsCollapsed(!isCollapsed)}
          className="p-1 hover:bg-gray-100 rounded transition-colors"
          aria-label={isCollapsed ? 'Expand panel' : 'Collapse panel'}
        >
          {isCollapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
      </div>

      {/* Content */}
      {!isCollapsed && (
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto p-4 space-y-3"
          style={{ maxHeight: '600px' }}
        >
          {events.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Loader2 className="h-8 w-8 animate-spin mx-auto mb-3" />
              <p>Waiting for AI agent to start...</p>
            </div>
          ) : (
            <>
              {/* Progress indicator */}
              {!isComplete && thoughts.length > 0 && (
                <div className="mb-4">
                  <div className="text-sm text-muted-foreground mb-1">
                    Iteration {lastIteration}
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-blue-500 h-2 rounded-full transition-all duration-300"
                      style={{ width: `${Math.min((thoughts.length * 10), 90)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Event stream */}
              {events.map((event, index) => (
                <div key={index} className="animate-in fade-in-0 slide-in-from-bottom-2 duration-300">
                  <div className="text-xs text-muted-foreground mb-1">
                    {formatEventTime(event.timestamp)}
                  </div>

                  {isAgentThinkingEvent(event) && (
                    <NLThoughtDisplay event={event} />
                  )}

                  {(isToolCallEvent(event) || isToolResultEvent(event) || isStepCreatedEvent(event)) && (
                    <NLActionDisplay event={event} />
                  )}
                </div>
              ))}

              {/* Current action indicator */}
              {currentAction && (
                <div className="sticky bottom-0 bg-blue-50 dark:bg-blue-950 p-3 rounded-lg border border-blue-200 dark:border-blue-800">
                  <div className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                    <span className="text-sm font-medium text-blue-900 dark:text-blue-100">
                      {currentActionDescription}
                    </span>
                  </div>
                </div>
              )}

              {/* Completion summary */}
              {isComplete && summary && (
                <div className="sticky bottom-0 bg-green-50 dark:bg-green-950 p-4 rounded-lg border border-green-200 dark:border-green-800">
                  <div className="flex items-center gap-2 mb-2">
                    <CheckCircle2 className="h-5 w-5 text-green-600" />
                    <span className="font-medium text-green-900 dark:text-green-100">Test Complete</span>
                  </div>
                  <p className="text-sm text-green-800 dark:text-green-200">{summary}</p>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Footer with stats */}
      {!isCollapsed && events.length > 0 && (
        <div className="border-t p-3 text-xs text-muted-foreground">
          <div className="flex justify-between">
            <span>Thoughts: {thoughts.length}</span>
            <span>Actions: {actions.length}</span>
            <span>Steps: {actions.filter(isStepCreatedEvent).length}</span>
          </div>
        </div>
      )}
    </Card>
  );
}
