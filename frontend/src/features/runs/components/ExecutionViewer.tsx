'use client';

import React, { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { Card, Badge, Progress } from '@/shared/ui';
import type { ExecutionState, StepExecutionState } from '@/generated';
import { Loader2, CheckCircle2, XCircle, Clock, ChevronDown, ChevronUp, Activity } from 'lucide-react';
import { formatDuration } from '../lib/utils';

interface ExecutionViewerProps {
  executionState: ExecutionState;
  isLive: boolean;
  isConnected?: boolean;
  className?: string;
}

export function ExecutionViewer({
  executionState,
  isLive,
  isConnected = true,
  className
}: ExecutionViewerProps) {
  const [isCollapsed, setIsCollapsed] = React.useState(false);

  const progress = useMemo(() => {
    if (executionState.total_steps === 0) return 0;
    const completedSteps = executionState.steps.filter(
      s => s.status === 'passed' || s.status === 'failed'
    ).length;
    return (completedSteps / executionState.total_steps) * 100;
  }, [executionState]);

  const elapsedTime = useMemo(() => {
    const start = new Date(executionState.started_at);
    const end = executionState.status === 'completed' || executionState.status === 'failed'
      ? new Date(executionState.updated_at)
      : new Date();
    return Math.floor((end.getTime() - start.getTime()) / 1000);
  }, [executionState]);

  const getStatusIcon = () => {
    if (!isConnected) return <Activity className="h-4 w-4 text-orange-500" />;
    if (executionState.status === 'completed') return <CheckCircle2 className="h-4 w-4 text-green-500" />;
    if (executionState.status === 'failed') return <XCircle className="h-4 w-4 text-red-500" />;
    return <Loader2 className="h-4 w-4 animate-spin text-blue-500" />;
  };

  const getStatusText = () => {
    if (!isConnected) return 'Disconnected';
    if (executionState.status === 'completed') return 'Completed';
    if (executionState.status === 'failed') return 'Failed';
    if (executionState.status === 'starting') return 'Starting...';
    return 'Running';
  };

  return (
    <Card className={cn('flex flex-col h-full', className)}>
      {/* Header */}
      <div className="p-4 border-b">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h3 className="font-semibold">Test Execution</h3>
            {isLive && (
              <Badge variant="secondary" className="animate-pulse">
                <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                Live
              </Badge>
            )}
          </div>
          <button
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="p-1 hover:bg-gray-100 rounded transition-colors"
            aria-label={isCollapsed ? 'Expand panel' : 'Collapse panel'}
          >
            {isCollapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
        </div>

        {!isCollapsed && (
          <>
            <div className="flex items-center gap-4 mt-3 text-sm">
              <div className="flex items-center gap-2">
                {getStatusIcon()}
                <span className="text-muted-foreground">{getStatusText()}</span>
              </div>
              <span className="text-muted-foreground">
                Step {executionState.current_step_index + 1} of {executionState.total_steps}
              </span>
              <span className="text-muted-foreground">
                {formatDuration(elapsedTime * 1000)}
              </span>
            </div>

            {/* Progress bar */}
            <Progress value={progress} className="mt-3 h-2" />
          </>
        )}
      </div>

      {/* Steps list */}
      {!isCollapsed && (
        <div className="flex-1 overflow-y-auto">
          <div className="p-4 space-y-2">
            {executionState.steps.map((step, index) => (
              <StepItem
                key={step.step_id}
                step={step}
                index={index}
                isCurrent={index === executionState.current_step_index && executionState.status === 'running'}
              />
            ))}
          </div>
        </div>
      )}

      {/* Footer with stats */}
      {!isCollapsed && executionState.steps.length > 0 && (
        <div className="border-t p-3 text-xs text-muted-foreground">
          <div className="flex justify-between">
            <span>Passed: {executionState.steps.filter(s => s.status === 'passed').length}</span>
            <span>Failed: {executionState.steps.filter(s => s.status === 'failed').length}</span>
            <span>Pending: {executionState.steps.filter(s => s.status === 'pending').length}</span>
          </div>
        </div>
      )}
    </Card>
  );
}

interface StepItemProps {
  step: StepExecutionState;
  index: number;
  isCurrent: boolean;
}

function StepItem({ step, index, isCurrent }: StepItemProps) {
  const getIcon = () => {
    switch (step.status) {
      case 'running': return <Loader2 className="w-4 h-4 animate-spin text-blue-500" />;
      case 'passed': return <CheckCircle2 className="w-4 h-4 text-green-500" />;
      case 'failed': return <XCircle className="w-4 h-4 text-red-500" />;
      default: return <Clock className="w-4 h-4 text-gray-400" />;
    }
  };

  const getDuration = () => {
    if (!step.started_at || !step.completed_at) return null;
    const start = new Date(step.started_at);
    const end = new Date(step.completed_at);
    const durationMs = end.getTime() - start.getTime();
    return formatDuration(durationMs);
  };

  return (
    <div className={cn(
      'flex items-start gap-3 p-3 rounded-lg transition-all',
      isCurrent && 'bg-blue-50 dark:bg-blue-950 ring-2 ring-blue-500',
      step.status === 'running' && 'animate-pulse'
    )}>
      {getIcon()}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-xs text-muted-foreground">#{index + 1}</span>
          <Badge variant="outline" className="text-xs">{step.step_type}</Badge>
          {step.completed_at && (
            <span className="text-xs text-muted-foreground ml-auto">
              {getDuration()}
            </span>
          )}
        </div>
        <p className="text-sm break-words">{step.description || `${step.step_type} step`}</p>
        {step.current_command && (
          <p className="text-xs text-muted-foreground mt-1">
            {step.current_command}
          </p>
        )}
        {step.error && (
          <p className="text-xs text-red-600 dark:text-red-400 mt-1">{step.error}</p>
        )}
      </div>
    </div>
  );
}
