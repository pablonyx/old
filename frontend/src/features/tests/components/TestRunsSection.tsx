'use client';

import { formatDistanceToNow } from 'date-fns';
import { RunStatusEnum } from '@/generated';

interface TestRunsSectionProps {
  testId?: string;
  lastRunAt?: Date | null;
  duration?: string | null;
  status?: RunStatusEnum;
  runCount?: number;
}

export function TestRunsSection({
  lastRunAt,
  duration,
  status,
  runCount = 0,
}: TestRunsSectionProps) {
  const getStatusColor = (status?: RunStatusEnum) => {
    switch (status) {
      case 'success':
        return 'text-gray-600';
      case 'failed':
        return 'text-gray-600';
      case 'flaky':
        return 'text-gray-600';
      default:
        return 'text-gray-400';
    }
  };

  const getStatusLabel = (status?: RunStatusEnum) => {
    switch (status) {
      case 'success':
        return 'Passed';
      case 'failed':
        return 'Failed';
      case 'flaky':
        return 'Flaky';
      case 'not_run':
        return 'Not run';
      default:
        return 'Unknown';
    }
  };

  return (
    <div className="space-y-1">
      <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
        RECENT RUNS
      </h3>

      {runCount > 0 && lastRunAt ? (
        <div className="space-y-2">
          <div className="flex items-center gap-3 py-2 px-3">
            {/* Status dot */}
            <div className="w-2 h-2 rounded-full bg-gray-400 flex-shrink-0" />

            {/* Run info */}
            <div className="flex items-center gap-2 text-sm text-gray-600 flex-1">
              <span>
                {formatDistanceToNow(new Date(lastRunAt), { addSuffix: true })}
              </span>
              <span>•</span>
              <span>{duration || 'Unknown duration'}</span>
              <span>•</span>
              <span className={getStatusColor(status)}>
                {getStatusLabel(status)}
              </span>
            </div>
          </div>

          {runCount > 1 && (
            <div className="px-3 text-xs text-gray-400">
              {runCount - 1} more run{runCount - 1 !== 1 ? 's' : ''}
            </div>
          )}
        </div>
      ) : (
        <div className="text-center py-8 text-gray-400 text-sm">
          No runs yet
        </div>
      )}
    </div>
  );
}
