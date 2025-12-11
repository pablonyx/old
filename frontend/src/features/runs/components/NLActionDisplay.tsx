'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import {
  NLToolCallEvent,
  NLToolResultEvent,
  NLStepCreatedEvent,
  getToolActionDescription,
} from '@/types/nl-execution';
import {
  Globe,
  MousePointer,
  Keyboard,
  FileText,
  Camera,
  CheckCircle,
  XCircle,
  Clock,
  Plus,
  ChevronRight,
} from 'lucide-react';

type ActionEvent = NLToolCallEvent | NLToolResultEvent | NLStepCreatedEvent;

interface NLActionDisplayProps {
  event: ActionEvent;
  className?: string;
}

export function NLActionDisplay({ event, className }: NLActionDisplayProps) {
  const [isExpanded, setIsExpanded] = React.useState(false);

  const getIcon = () => {
    if (event.event === 'nl_step_created') {
      return <Plus className="h-4 w-4 text-green-500" />;
    }

    if (event.event === 'nl_tool_result') {
      return event.success ? (
        <CheckCircle className="h-4 w-4 text-green-500" />
      ) : (
        <XCircle className="h-4 w-4 text-red-500" />
      );
    }

    // Tool call icons
    const toolName = (event as NLToolCallEvent).tool_name;
    const iconMap: Record<string, React.ReactNode> = {
      'exploration.navigate': <Globe className="h-4 w-4 text-blue-500" />,
      'exploration.click': <MousePointer className="h-4 w-4 text-purple-500" />,
      'exploration.type': <Keyboard className="h-4 w-4 text-indigo-500" />,
      'exploration.get_page_info': <FileText className="h-4 w-4 text-gray-500" />,
      'exploration.screenshot': <Camera className="h-4 w-4 text-pink-500" />,
      'test_step.navigate': <Globe className="h-4 w-4 text-blue-600" />,
      'test_step.click': <MousePointer className="h-4 w-4 text-purple-600" />,
      'test_step.type': <Keyboard className="h-4 w-4 text-indigo-600" />,
    };

    return iconMap[toolName] || <ChevronRight className="h-4 w-4 text-gray-500" />;
  };

  const getTitle = () => {
    if (event.event === 'nl_step_created') {
      const stepEvent = event as NLStepCreatedEvent;
      return `Step ${stepEvent.order + 1}: ${stepEvent.step_type}`;
    }

    if (event.event === 'nl_tool_result') {
      const resultEvent = event as NLToolResultEvent;
      return resultEvent.success ? 'Success' : 'Failed';
    }

    return getToolActionDescription(event as NLToolCallEvent);
  };

  const getDetails = () => {
    if (event.event === 'nl_step_created') {
      const stepEvent = event as NLStepCreatedEvent;
      return {
        'Type': stepEvent.step_type,
        'Target': stepEvent.step_data.targetDescription || stepEvent.step_data.url || 'N/A',
        'Reasoning': stepEvent.agent_reasoning,
      };
    }

    if (event.event === 'nl_tool_result') {
      const resultEvent = event as NLToolResultEvent;
      return {
        'Duration': `${resultEvent.duration_ms}ms`,
        'Error': resultEvent.error || null,
        ...resultEvent.result,
      };
    }

    const callEvent = event as NLToolCallEvent;
    return callEvent.tool_input;
  };

  const details = getDetails();
  const hasDetails = Object.keys(details).length > 0;

  return (
    <div className={cn('group', className)}>
      <div
        className={cn(
          'flex items-start gap-3 p-2 rounded-lg transition-colors',
          'hover:bg-gray-50 dark:hover:bg-gray-900',
          event.event === 'nl_tool_result' && !(event as NLToolResultEvent).success && 'bg-red-50 dark:bg-red-950'
        )}
      >
        <div className="flex-shrink-0 mt-0.5">
          {getIcon()}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-medium">{getTitle()}</h4>
            {event.event === 'nl_tool_result' && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Clock className="h-3 w-3" />
                {(event as NLToolResultEvent).duration_ms}ms
              </span>
            )}
          </div>

          {hasDetails && (
            <>
              {!isExpanded && (
                <button
                  onClick={() => setIsExpanded(true)}
                  className="text-xs text-blue-600 hover:text-blue-700 mt-1"
                >
                  Show details
                </button>
              )}

              {isExpanded && (
                <div className="mt-2 text-xs space-y-1">
                  {Object.entries(details).map(([key, value]) => {
                    if (!value) return null;
                    return (
                      <div key={key} className="flex items-start gap-2">
                        <span className="font-medium text-muted-foreground min-w-[80px]">
                          {key}:
                        </span>
                        <span className="text-gray-700 dark:text-gray-300 break-all">
                          {typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)}
                        </span>
                      </div>
                    );
                  })}
                  <button
                    onClick={() => setIsExpanded(false)}
                    className="text-xs text-blue-600 hover:text-blue-700 mt-1"
                  >
                    Hide details
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Step creation highlight */}
      {event.event === 'nl_step_created' && (
        <div className="ml-9 mt-1 pl-3 border-l-2 border-green-300 dark:border-green-700">
          <p className="text-xs text-green-700 dark:text-green-300">
            New test step added to sequence
          </p>
        </div>
      )}
    </div>
  );
}
