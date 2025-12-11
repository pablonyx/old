'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { StatusBadge } from '@/shared/ui/status-badge';
import { ChevronRight, Clock } from 'lucide-react';

// Import the generated types
type StepReplayData = {
  stepId: string;
  actionId: string;
  type: string;
  status: string;
  startTime: Date;
  endTime: Date;
  duration: number;
  screenshots: {
    stepId: string;
    beforeUrl?: string | null;
    afterUrl?: string | null;
  };
  consoleLogsCount: number;
  networkRequestsCount: number;
};

interface StepTimelineProps {
  steps: StepReplayData[];
  selectedStepId: string | null;
  onStepSelect: (stepId: string) => void;
}

export const StepTimeline: React.FC<StepTimelineProps> = ({
  steps,
  selectedStepId,
  onStepSelect,
}) => {
  const formatDuration = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  const formatTime = (date: Date) => {
    return new Date(date).toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3,
    });
  };

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case 'passed':
      case 'completed':
        return <StatusBadge status="success" label="Passed" />;
      case 'failed':
        return <StatusBadge status="failed" label="Failed" />;
      case 'error':
        return <StatusBadge status="failed" label="Error" />;
      default:
        return <StatusBadge status="not_run" label={status} />;
    }
  };

  const getStepDisplayName = (step: StepReplayData, index: number) => {
    // Convert type to a more readable format
    const typeMap: { [key: string]: string } = {
      'goto': 'Navigate',
      'click': 'Click',
      'type': 'Type',
      'element_check': 'Element Check',
      'ai_assert': 'AI Assertion',
      'page_check': 'Page Check',
      'wait_for_url': 'Wait for URL',
      'js_assert': 'JS Assertion',
    };

    const displayType = typeMap[step.type] || step.type;
    return `${index + 1}. ${displayType}`;
  };

  if (!steps || steps.length === 0) {
    return (
      <div className="p-4 text-center text-gray-500">
        No steps available
      </div>
    );
  }

  return (
    <div className="max-h-[600px] overflow-y-auto">
      <div className="space-y-1">
        {steps.map((step, index) => (
          <div
            key={step.stepId}
            className={cn(
              "cursor-pointer rounded-lg border border-transparent p-3 transition-colors hover:bg-gray-50",
              selectedStepId === step.stepId && "bg-blue-50 border-blue-200"
            )}
            onClick={() => onStepSelect(step.stepId)}
          >
            <div className="flex items-start justify-between">
              <div className="flex-1 min-w-0">
                <div className="flex items-center space-x-2">
                  <span className="text-sm font-medium text-gray-900">
                    {getStepDisplayName(step, index)}
                  </span>
                  {selectedStepId === step.stepId && (
                    <ChevronRight className="h-4 w-4 text-blue-500" />
                  )}
                </div>

                <div className="mt-1 flex items-center space-x-2">
                  {getStatusBadge(step.status)}
                  <span className="text-xs text-gray-500 flex items-center">
                    <Clock className="mr-1 h-3 w-3" />
                    {formatDuration(step.duration)}
                  </span>
                </div>

                <div className="mt-1 text-xs text-gray-400">
                  {formatTime(step.startTime)}
                </div>

                {/* Step metadata */}
                <div className="mt-2 flex space-x-4 text-xs text-gray-500">
                  {step.screenshots.beforeUrl || step.screenshots.afterUrl ? (
                    <span>📷 Screenshots</span>
                  ) : null}
                  {step.networkRequestsCount > 0 && (
                    <span>🌐 {step.networkRequestsCount} requests</span>
                  )}
                  {step.consoleLogsCount > 0 && (
                    <span>📋 {step.consoleLogsCount} logs</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
