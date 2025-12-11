'use client';

import React from 'react';
import { Clock, CheckCircle, XCircle, AlertCircle, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@shared/ui/badge';
import { ScrollArea } from '@shared/ui/scroll-area';
import type { ReplayTimeline, TimelineEntry, StepReplayData } from '@/generated';

interface ReplayStepListProps {
  timeline: ReplayTimeline;
  steps: StepReplayData[];
  currentFrame: number;
  onStepClick: (stepId: string) => void;
  selectedStepId: string | null;
}

interface StepInfo {
  stepId: string;
  status: string;
  description?: string;
  startFrame: number;
  endFrame?: number;
  duration?: number;
}

const getStatusIcon = (status: string) => {
  switch (status.toLowerCase()) {
    case 'passed':
    case 'success':
      return <CheckCircle className="h-4 w-4 text-green-500" />;
    case 'failed':
    case 'error':
      return <XCircle className="h-4 w-4 text-red-500" />;
    case 'running':
    case 'pending':
      return <Clock className="h-4 w-4 text-yellow-500" />;
    default:
      return <AlertCircle className="h-4 w-4 text-gray-500" />;
  }
};

const getStatusColor = (status: string) => {
  switch (status.toLowerCase()) {
    case 'passed':
    case 'success':
      return 'bg-green-50 text-green-700 border-green-200';
    case 'failed':
    case 'error':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'running':
    case 'pending':
      return 'bg-yellow-50 text-yellow-700 border-yellow-200';
    default:
      return 'bg-gray-50 text-gray-700 border-gray-200';
  }
};

export const ReplayStepList: React.FC<ReplayStepListProps> = ({
  timeline,
  steps,
  currentFrame,
  onStepClick,
  selectedStepId
}) => {
  // Extract step information from timeline entries
  const stepsInfo: StepInfo[] = React.useMemo(() => {
    const stepMap = new Map<string, StepInfo>();

    timeline.entries.forEach((entry: TimelineEntry) => {
      if (entry.type === 'step_start' && entry.data.stepId) {
        stepMap.set(entry.data.stepId, {
          stepId: entry.data.stepId,
          status: entry.data.status || 'unknown',
          startFrame: entry.frameNumber,
        });
      } else if (entry.type === 'step_end' && entry.data.stepId) {
        const existing = stepMap.get(entry.data.stepId);
        if (existing) {
          existing.endFrame = entry.frameNumber;
          existing.duration = entry.timestamp - (timeline.entries.find(e =>
            e.type === 'step_start' && e.data.stepId === entry.data.stepId
          )?.timestamp || 0);
          existing.status = entry.data.status || existing.status;
        }
      }
    });

    // Merge with descriptions from manifest steps
    steps.forEach((manifestStep) => {
      const existing = stepMap.get(manifestStep.stepId);
      if (existing) {
        existing.description = manifestStep.description || `Step ${manifestStep.stepId}`;
      }
    });

    return Array.from(stepMap.values()).sort((a, b) => a.startFrame - b.startFrame);
  }, [timeline, steps]);

  const formatDuration = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  const isStepActive = (step: StepInfo) => {
    return currentFrame >= step.startFrame &&
           (step.endFrame === undefined || currentFrame <= step.endFrame);
  };

  const isStepPassed = (step: StepInfo) => {
    return step.endFrame !== undefined && currentFrame > step.endFrame;
  };

  return (
    <div className="h-full flex flex-col bg-white">
      {/* Header */}
      <div className="p-4 border-b bg-gray-50">
        <h3 className="text-sm font-medium text-gray-900">Step Timeline</h3>
        <p className="text-xs text-gray-500 mt-1">
          {stepsInfo.length} steps • Frame {currentFrame}
        </p>
      </div>

      {/* Steps List */}
      <ScrollArea className="flex-1">
        {stepsInfo.length === 0 ? (
          <div className="flex items-center justify-center h-32 text-gray-500">
            <div className="text-center">
              <Clock className="h-8 w-8 mx-auto mb-2 text-gray-400" />
              <p className="text-sm">No steps recorded</p>
            </div>
          </div>
        ) : (
          <div className="p-2 space-y-1">
            {stepsInfo.map((step, index) => {
              const isActive = isStepActive(step);
              const isPassed = isStepPassed(step);
              const isSelected = selectedStepId === step.stepId;

              return (
                <button
                  key={step.stepId}
                  onClick={() => onStepClick(step.stepId)}
                  className={cn(
                    'w-full text-left p-3 rounded-lg border transition-all duration-200',
                    'hover:shadow-sm hover:border-gray-300',
                    isSelected && 'ring-2 ring-blue-500 ring-offset-1',
                    isActive && !isSelected && 'bg-blue-50 border-blue-200',
                    isPassed && !isActive && !isSelected && 'bg-gray-50 border-gray-200',
                    !isActive && !isPassed && !isSelected && 'border-gray-100'
                  )}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-start space-x-2 flex-1 min-w-0">
                      {getStatusIcon(step.status)}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center space-x-2 mb-1">
                          <span className="text-sm font-medium text-gray-900  ">
                            {step.description || `Step ${index + 1}`}
                          </span>
                          <Badge
                            variant="secondary"
                            className={cn('text-xs px-2 py-0.5', getStatusColor(step.status))}
                          >
                            {step.status}
                          </Badge>
                        </div>

                        <div className="text-xs text-gray-500 space-y-1">
                          <div>Frame {step.startFrame}{step.endFrame ? ` - ${step.endFrame}` : ''}</div>
                          {step.duration && (
                            <div>Duration: {formatDuration(step.duration)}</div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex-shrink-0 ml-2">
                      <ChevronRight className={cn(
                        'h-4 w-4 text-gray-400 transition-transform',
                        isSelected && 'rotate-90'
                      )} />
                    </div>
                  </div>

                  {/* Progress indicator */}
                  {isActive && (
                    <div className="mt-2 bg-gray-200 rounded-full h-1 overflow-hidden">
                      <div
                        className="bg-blue-500 h-full transition-all duration-300"
                        style={{
                          width: step.endFrame
                            ? `${Math.min(100, ((currentFrame - step.startFrame) / (step.endFrame - step.startFrame)) * 100)}%`
                            : '100%'
                        }}
                      />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </ScrollArea>
    </div>
  );
};
