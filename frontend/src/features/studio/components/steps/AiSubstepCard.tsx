'use client';

import {
  Brain,
  Search,
  Zap,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useState } from 'react';

interface AiSubstep {
  id: string;
  type: 'thinking' | 'analyzing' | 'action' | 'result';
  content: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  timestamp: number;
  metadata?: {
    action?: string;
    selector?: string;
    confidence?: number;
    cost?: number;
  };
}

interface AiSubstepCardProps {
  substep: AiSubstep;
}

// Get icon and styles based on substep type and status - using neutral tones
const getSubstepConfig = (type: AiSubstep['type'], status: AiSubstep['status']) => {
  const configs = {
    thinking: {
      icon: Brain,
      color: 'text-gray-500',
      bgColor: 'bg-gray-50',
      borderColor: 'border-gray-200',
      title: 'Thinking',
      isCollapsible: true
    },
    analyzing: {
      icon: Search,
      color: 'text-gray-500',
      bgColor: 'bg-gray-50',
      borderColor: 'border-gray-200',
      title: 'Analyzing',
      isCollapsible: true
    },
    action: {
      icon: Zap,
      color: 'text-gray-700',
      bgColor: 'bg-white',
      borderColor: 'border-gray-300',
      title: 'Action',
      isCollapsible: false
    },
    result: {
      icon: status === 'completed' ? CheckCircle2 : status === 'failed' ? XCircle : AlertCircle,
      color: status === 'completed' ? 'text-gray-600' : status === 'failed' ? 'text-red-600' : 'text-gray-600',
      bgColor: status === 'completed' ? 'bg-gray-50' : status === 'failed' ? 'bg-red-50' : 'bg-gray-50',
      borderColor: status === 'completed' ? 'border-gray-200' : status === 'failed' ? 'border-red-200' : 'border-gray-200',
      title: 'Result',
      isCollapsible: false
    }
  };

  return configs[type] || configs.thinking;
};

export function AiSubstepCard({ substep }: AiSubstepCardProps) {
  const config = getSubstepConfig(substep.type, substep.status);
  const Icon = config.icon;
  const [isExpanded, setIsExpanded] = useState(substep.type === 'action' || substep.type === 'result');

  // Format timestamp
  const formatTime = (timestamp: number) => {
    return new Date(timestamp).toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  };

  // Extract action verb from content for action steps
  const extractActionVerb = (content: string) => {
    // First try to match "Action: VERB - description"
    let match = content.match(/Action:\s*([A-Z_]+)\s*-/);
    if (match) return match[1];

    // Then try "VERB:" at the start
    match = content.match(/^([A-Z_]+):/);
    if (match) return match[1];

    // Try "Using tool: verb"
    match = content.match(/Using tool:\s*(\w+)/);
    if (match) {
      const tool = match[1];
      // Map tool names to action verbs
      const toolMap: Record<string, string> = {
        'click': 'CLICK',
        'type': 'TYPE',
        'verify_content': 'PAGE_CHECK',
        'complete_objective': 'COMPLETE',
        'find_element': 'FIND',
        'navigate': 'NAVIGATE',
        'analyze_page': 'ANALYZE'
      };
      return toolMap[tool.toLowerCase()] || tool.toUpperCase();
    }

    return null;
  };

  const actionVerb = substep.type === 'action' ? extractActionVerb(substep.content) : null;

  // Clean content by removing timestamps and redundant prefixes
  const cleanContent = (content: string) => {
    // Remove timestamp prefix like "[2025-07-16T21:08:10.805819]"
    let cleaned = content.replace(/^\[[^\]]+\]\s*/, '');

    // Remove "Action: VERB - " prefix if we already extracted the verb
    if (actionVerb) {
      cleaned = cleaned.replace(new RegExp(`Action:\\s*${actionVerb}\\s*-\\s*`, 'i'), '');
    }

    // Remove "Using tool: toolname with input:" and show the actual input if present
    cleaned = cleaned.replace(/Using tool:\s*\w+\s*with input:\s*({.*})/i, (match, input) => {
      try {
        const parsed = JSON.parse(input);
        // Format the input nicely
        if (parsed.description) return `Looking for: ${parsed.description}`;
        if (parsed.text) return `Typing: "${parsed.text}"`;
        if (parsed.content) return `Checking: ${parsed.content}`;
        if (parsed.selector) return `Target: ${parsed.selector}`;
        return Object.entries(parsed)
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ');
      } catch {
        return input;
      }
    });

    // If it's just "Using tool: X", convert to cleaner format
    cleaned = cleaned.replace(/Using tool:\s*(\w+)\s*$/i, 'Executing $1');

    return cleaned.trim();
  };

  // Truncate content for collapsed state - show meaningful summary
  const truncateContent = (text: string, maxLength: number = 80) => {
    if (text.length <= maxLength) return text;

    // For thinking steps, try to extract the first meaningful sentence
    if (substep.type === 'thinking') {
      // Look for numbered lists
      const listMatch = text.match(/1\.\s*([^2\n]+)/);
      if (listMatch) return listMatch[1].trim() + '...';

      // Look for first sentence
      const sentenceMatch = text.match(/^([^.!?]+[.!?])/);
      if (sentenceMatch && sentenceMatch[1].length <= maxLength) {
        return sentenceMatch[1];
      }
    }

    return text.substring(0, maxLength).trim() + '...';
  };

  return (
    <div
      className={cn(
        "relative ml-8 mb-1.5 rounded-md border transition-all duration-200",
        config.bgColor,
        config.borderColor,
        substep.type === 'action' && "shadow-sm",
        substep.status === 'in_progress' && "animate-pulse"
      )}
    >
      {/* Connection line from parent */}
      <div className="absolute -left-8 top-3 w-8 h-0.5 bg-gray-200" />
      <div className="absolute -left-8 top-0 bottom-0 w-0.5 bg-gray-200" />

      <div
        className={cn(
          "flex items-start gap-2 p-2",
          config.isCollapsible && "cursor-pointer hover:bg-gray-100/50"
        )}
        onClick={() => config.isCollapsible && setIsExpanded(!isExpanded)}
      >
        {/* Expand/Collapse icon for collapsible items */}
        {config.isCollapsible && (
          <div className="flex-shrink-0 mt-0.5">
            {isExpanded ? (
              <ChevronDown className="h-3 w-3 text-gray-400" />
            ) : (
              <ChevronRight className="h-3 w-3 text-gray-400" />
            )}
          </div>
        )}

        {/* Icon */}
        <div className={cn(
          "flex-shrink-0",
          !config.isCollapsible && "ml-4"
        )}>
          {substep.status === 'in_progress' ? (
            <Loader2 className={cn("h-3.5 w-3.5 animate-spin", config.color)} />
          ) : (
            <Icon className={cn("h-3.5 w-3.5", config.color)} />
          )}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            {actionVerb && (
              <span className="text-xs font-medium text-gray-700 uppercase">
                {actionVerb.replace(/_/g, ' ')}
              </span>
            )}
            {!actionVerb && substep.type !== 'action' && (
              <span className={cn("text-xs", config.color)}>
                {config.title}
              </span>
            )}
            <span className="text-xs text-gray-400">
              {formatTime(substep.timestamp)}
            </span>
          </div>

          {/* Show content based on expanded state */}
          {(isExpanded || substep.type === 'action') && (
            <p className="text-xs text-gray-600 mt-0.5 break-words">
              {cleanContent(substep.content)}
            </p>
          )}

          {!isExpanded && substep.type !== 'action' && (
            <p className="text-xs text-gray-500 mt-0.5 italic">
              {truncateContent(cleanContent(substep.content))}
            </p>
          )}

          {/* Metadata - only show when expanded */}
          {isExpanded && substep.metadata && (
            <div className="mt-1 flex flex-wrap gap-2">
              {substep.metadata.confidence !== undefined && (
                <span className="text-xs text-gray-400">
                  {Math.round(substep.metadata.confidence * 100)}% confident
                </span>
              )}
              {substep.metadata.selector && (
                <span className="text-xs text-gray-400 font-mono">
                  {substep.metadata.selector}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Status indicator */}
        {substep.status === 'completed' && substep.type === 'action' && (
          <CheckCircle2 className="h-3.5 w-3.5 text-gray-500 flex-shrink-0" />
        )}
        {substep.status === 'failed' && (
          <XCircle className="h-3.5 w-3.5 text-red-500 flex-shrink-0" />
        )}
      </div>
    </div>
  );
}

// Container component for multiple substeps
interface AiSubstepsContainerProps {
  substeps: AiSubstep[];
  isExpanded: boolean;
  isRunning?: boolean;
}

export function AiSubstepsContainer({ substeps, isExpanded, isRunning }: AiSubstepsContainerProps) {
  // Count action steps
  const actionSteps = substeps.filter(s => s.type === 'action');
  const completedActions = actionSteps.filter(s => s.status === 'completed').length;

  return (
    <div className={cn(
      "transition-all duration-300",
      isExpanded ? "opacity-100" : "opacity-0 h-0 overflow-hidden"
    )}>
      <div className="px-4 py-3 bg-gray-50/30">
        <div className="text-xs font-medium text-gray-500 mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span>AI Progress</span>
            {actionSteps.length > 0 && (
              <span className="text-gray-400">
                ({completedActions}/{actionSteps.length} actions)
              </span>
            )}
          </div>
          {isRunning && substeps.length === 0 && (
            <span className="text-gray-400 animate-pulse text-xs">Starting...</span>
          )}
        </div>

        <div className="relative">
          {/* Main vertical line - more subtle */}
          {substeps.length > 0 && (
            <div className="absolute left-4 top-0 bottom-0 w-px bg-gray-200" />
          )}

          {/* Substeps */}
          <div className="pl-2">
            {substeps.map((substep) => (
              <AiSubstepCard
                key={substep.id}
                substep={substep}
              />
            ))}


            {/* Show loading indicator if running but no substeps yet */}
            {isRunning && substeps.length === 0 && (
              <div className="flex items-center gap-2 text-xs text-gray-400 animate-pulse ml-4">
                <Loader2 className="h-3 w-3 animate-spin" />
                Analyzing page...
              </div>
            )}

            {/* Show continuing indicator if running with substeps */}
            {/* {isRunning && substeps.length > 0 && substeps[substeps.length - 1]?.status !== 'failed' && (
              <div className="ml-12 mt-1 flex items-center gap-1 text-xs text-gray-400 animate-pulse">
                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                <span>Processing...</span>
              </div>
            )} */}
          </div>
        </div>

        {/* Show final cost if available */}
        {/* {!isRunning && substeps.length > 0 && (() => {
          const totalCost = substeps.reduce((sum, s) => sum + (s.metadata?.cost || 0), 0);
          if (totalCost > 0) {
            return (
              <div className="mt-2 pt-2 border-t border-gray-200 text-xs text-gray-400">
                Total cost: ${totalCost.toFixed(4)}
              </div>
            );
          }
          return null;
        })()} */}
      </div>
    </div>
  );
}
