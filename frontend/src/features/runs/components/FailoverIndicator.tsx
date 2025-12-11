import React from 'react';
import { RotateCw } from 'lucide-react';
import { Badge } from '@/shared/ui/badge';
import { cn } from '@/shared/utils';
import type { FailoverStatus } from '../hooks/useFailoverStatus';

interface FailoverIndicatorProps {
  status?: FailoverStatus;
  isRegeneration?: boolean;
  parentRunId?: string | null;
}

export function FailoverIndicator({ status, isRegeneration, parentRunId }: FailoverIndicatorProps) {
  // Show active failover status
  if (status) {
    const stageMessages = {
      analyzing: 'Analyzing failure',
      generating: 'Generating fix',
      running: 'Running new test',
      complete: 'Failover complete',
      failed: 'Failover failed'
    };

    return (
      <Badge
        variant="outline"
        className={cn(
          "flex items-center gap-1 text-xs",
          status.stage === 'failed'
            ? "border-red-500 text-red-700 dark:text-red-400"
            : "border-blue-500 text-blue-700 dark:text-blue-400 animate-pulse"
        )}
      >
        <RotateCw className={cn(
          "w-3 h-3",
          status.stage !== 'complete' && status.stage !== 'failed' && "animate-spin"
        )} />
        {stageMessages[status.stage]}
      </Badge>
    );
  }

  // Show regeneration badge for regenerated runs
  if (isRegeneration && parentRunId) {
    return (
      <Badge
        variant="outline"
        className="flex items-center gap-1 text-xs border-green-500 text-green-700 dark:text-green-400"
      >
        <RotateCw className="w-3 h-3" />
        AI Regenerated
      </Badge>
    );
  }

  return null;
}
