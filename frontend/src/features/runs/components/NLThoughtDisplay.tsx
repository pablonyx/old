'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { NLAgentThinkingEvent } from '@/types/nl-execution';
import { Brain, Lightbulb, Target } from 'lucide-react';

interface NLThoughtDisplayProps {
  event: NLAgentThinkingEvent;
  className?: string;
}

export function NLThoughtDisplay({ event, className }: NLThoughtDisplayProps) {
  const [isExpanded, setIsExpanded] = React.useState(false);

  // Determine if the thought is truncated
  const maxPreviewLength = 150;
  const isTruncated = event.reasoning_text.length > maxPreviewLength;
  const displayText = isExpanded
    ? event.reasoning_text
    : event.reasoning_text.slice(0, maxPreviewLength) + (isTruncated ? '...' : '');

  const getIcon = () => {
    if (event.is_planning) {
      return <Target className="h-4 w-4 text-purple-500" />;
    }
    if (event.reasoning_text.toLowerCase().includes('think')) {
      return <Brain className="h-4 w-4 text-blue-500" />;
    }
    return <Lightbulb className="h-4 w-4 text-yellow-500" />;
  };

  const getLabel = () => {
    if (event.is_planning) return 'Planning';
    return 'Thinking';
  };

  return (
    <div className={cn('group relative', className)}>
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0 mt-0.5">
          {getIcon()}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-xs font-medium text-muted-foreground mb-1">
            {getLabel()}
          </div>
          <div
            className={cn(
              'text-sm text-gray-700 dark:text-gray-300 italic',
              'whitespace-pre-wrap break-words'
            )}
          >
            {displayText}
          </div>
          {isTruncated && (
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="text-xs text-blue-600 hover:text-blue-700 mt-1 font-medium"
            >
              {isExpanded ? 'Show less' : 'Show more'}
            </button>
          )}
        </div>
      </div>

      {/* Iteration indicator */}
      {event.iteration > 0 && (
        <div className="absolute top-0 right-0 text-xs text-muted-foreground bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded">
          Iter {event.iteration}
        </div>
      )}
    </div>
  );
}
