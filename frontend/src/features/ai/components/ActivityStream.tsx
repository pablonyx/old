'use client';

import { useEffect, useRef, useState, useMemo } from 'react';
import Image from 'next/image';
import {
  Globe,
  MousePointer,
  Keyboard,
  Search,
  Camera,
  Info,
  MousePointerClick,
  Type as TypeIcon,
  ChevronDown,
  Hand,
  CheckCircle,
  Clock,
  Brain,
  AlertCircle,
  MessageCircle,
  Circle,
  ChevronRight,
  X,
  Pause,
  Square
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { ScrollArea } from '@/shared/ui/scroll-area';
import { Button } from '@/shared/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';

// Types
export type ActivityType = 'exploration' | 'test_step' | 'reasoning' | 'error' | 'clarification';

export interface Activity {
  id: string;
  type: ActivityType;
  timestamp: string;
  action?: string;
  details?: Record<string, any>;
  status?: 'pending' | 'success' | 'failed';
  content?: string;
  error?: string;
  suggestion?: string;
  screenshot?: string;
  stepNumber?: number;
}

interface ActivityStreamProps {
  activities: Activity[];
  isLive?: boolean;
  className?: string;
  minimal?: boolean;
}

// Step type mapping for cleaner names
const STEP_NAMES: Record<string, string> = {
  'NAVIGATE': 'Navigate',
  'CLICK': 'Click',
  'TYPE': 'Type',
  'SELECT': 'Select',
  'HOVER': 'Hover',
  'AI_ASSERTION': 'Assert',
  'WAIT': 'Wait',
  'SCREENSHOT': 'Screenshot',
  'PAUSE': 'Pause',
  'STORE': 'Store Variable',
  'exploration.navigate': 'Navigate',
  'exploration.click': 'Click',
  'exploration.type': 'Type',
  'exploration.find_elements': 'Find Elements',
  'exploration.screenshot': 'Screenshot',
  'exploration.get_page_info': 'Get Page Info',
};

// Icon mapping with cleaner approach
const STEP_ICONS: Record<string, any> = {
  'NAVIGATE': Globe,
  'CLICK': MousePointerClick,
  'TYPE': TypeIcon,
  'SELECT': ChevronDown,
  'HOVER': Hand,
  'AI_ASSERTION': CheckCircle,
  'WAIT': Clock,
  'SCREENSHOT': Camera,
  'PAUSE': Pause,
  'STORE': Square,
  'exploration.navigate': Globe,
  'exploration.click': MousePointer,
  'exploration.type': Keyboard,
  'exploration.find_elements': Search,
  'exploration.screenshot': Camera,
  'exploration.get_page_info': Info,
};

// Get clean step name
function getStepName(activity: Activity): string {
  if (activity.type === 'reasoning') return 'AI Thinking';
  if (activity.type === 'error') return 'Error';
  if (activity.type === 'clarification') return 'Clarification';

  const action = activity.action || '';

  // Check for direct mapping
  if (STEP_NAMES[action]) return STEP_NAMES[action];

  // Check for test_step.X format
  if (action.startsWith('test_step.')) {
    const stepType = action.replace('test_step.', '').toUpperCase();
    return STEP_NAMES[stepType] || stepType;
  }

  // Use title from details if available
  if (activity.details?.title) return activity.details.title;

  // Fallback to cleaned action name
  return action.split('.').pop()?.replace(/_/g, ' ') || 'Action';
}

// Get step target/value for display
function getStepTarget(activity: Activity): string | null {
  if (!activity.details) return null;

  const { targetDescription, url, value, selector, assertion } = activity.details;

  if (targetDescription) return targetDescription;
  if (url) return url;
  if (value) return value;
  if (selector) return selector;
  if (assertion) return assertion.length > 50 ? assertion.substring(0, 50) + '...' : assertion;

  return null;
}

// Get icon for step
function getStepIcon(activity: Activity) {
  if (activity.type === 'reasoning') return Brain;
  if (activity.type === 'error') return AlertCircle;
  if (activity.type === 'clarification') return MessageCircle;

  const action = activity.action || '';

  // Direct lookup
  if (STEP_ICONS[action]) return STEP_ICONS[action];

  // test_step.X format
  if (action.startsWith('test_step.')) {
    const stepType = action.replace('test_step.', '').toUpperCase();
    return STEP_ICONS[stepType] || Info;
  }

  return Info;
}

// Minimal Activity Card
function MinimalActivityCard({ activity }: { activity: Activity }) {
  const Icon = getStepIcon(activity);
  const name = getStepName(activity);
  const target = getStepTarget(activity);
  const isError = activity.type === 'error' || activity.status === 'failed';

  return (
    <div className={cn(
      "flex items-center gap-3 px-3 py-2 rounded-md transition-colors",
      activity.type === 'exploration' && "hover:bg-gray-50",
      activity.type === 'test_step' && "hover:bg-green-50",
      activity.type === 'reasoning' && "hover:bg-purple-50",
      activity.type === 'error' && "bg-red-50 hover:bg-red-100",
      isError && activity.type !== 'error' && "bg-red-50"
    )}>
      {/* Icon */}
      <div className={cn(
        "flex-shrink-0",
        activity.type === 'exploration' && "text-gray-400",
        activity.type === 'test_step' && "text-green-600",
        activity.type === 'reasoning' && "text-purple-600",
        (activity.type === 'error' || isError) && "text-red-600"
      )}>
        <Icon className="h-4 w-4" />
      </div>

      {/* Step number for test steps */}
      {activity.stepNumber && (
        <div className="flex-shrink-0 w-5 h-5 bg-green-600 text-white rounded-full flex items-center justify-center text-xs font-medium">
          {activity.stepNumber}
        </div>
      )}

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className={cn(
            "text-sm font-medium",
            activity.type === 'exploration' && "text-gray-600",
            activity.type === 'test_step' && "text-gray-900",
            activity.type === 'reasoning' && "text-purple-700 italic",
            (activity.type === 'error' || isError) && "text-red-700"
          )}>
            {name}
          </span>
          {target && activity.type !== 'reasoning' && (
            <>
              <ChevronRight className="h-3 w-3 text-gray-400 flex-shrink-0" />
              <span className="text-sm text-gray-500 truncate">{target}</span>
            </>
          )}
          {activity.content && activity.type === 'reasoning' && (
            <span className="text-sm text-gray-500 italic truncate">{activity.content}</span>
          )}
        </div>
      </div>

      {/* Status */}
      {activity.status && activity.type !== 'error' && (
        <div className="flex-shrink-0">
          {activity.status === 'success' && <CheckCircle className="h-3.5 w-3.5 text-green-500" />}
          {activity.status === 'failed' && <X className="h-3.5 w-3.5 text-red-500" />}
          {activity.status === 'pending' && <Clock className="h-3.5 w-3.5 text-gray-400" />}
        </div>
      )}
    </div>
  );
}

// Detailed Error Card
function DetailedErrorCard({ activity }: { activity: Activity }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const Icon = getStepIcon(activity);
  const name = getStepName(activity);

  return (
    <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
      <div className="border border-red-200 bg-red-50 rounded-lg overflow-hidden">
        <CollapsibleTrigger asChild>
          <button className="w-full px-4 py-3 flex items-center gap-3 hover:bg-red-100 transition-colors text-left">
            <Icon className="h-4 w-4 text-red-600 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-red-900">{name}</span>
                <span className="text-sm text-red-700 truncate">
                  {activity.error || 'An error occurred'}
                </span>
              </div>
            </div>
            <ChevronRight className={cn(
              "h-4 w-4 text-red-600 transition-transform",
              isExpanded && "rotate-90"
            )} />
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <div className="px-4 pb-3 pt-1 space-y-3 border-t border-red-200">
            {/* Error Details */}
            <div className="space-y-2">
              <h4 className="text-xs font-medium text-red-900">Error Details</h4>
              <pre className="text-xs text-red-800 bg-red-100 p-2 rounded overflow-x-auto">
                {activity.error || 'No error details available'}
              </pre>
            </div>

            {/* Step Details */}
            {activity.details && Object.keys(activity.details).length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-medium text-red-900">Step Configuration</h4>
                <div className="text-xs space-y-1">
                  {Object.entries(activity.details).map(([key, value]) => (
                    <div key={key} className="flex gap-2">
                      <span className="text-red-700 font-medium">{key}:</span>
                      <span className="text-red-600">{String(value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Suggestion */}
            {activity.suggestion && (
              <div className="bg-amber-50 border border-amber-200 rounded p-2">
                <p className="text-xs text-amber-800">
                  <strong>Suggestion:</strong> {activity.suggestion}
                </p>
              </div>
            )}

            {/* Screenshot */}
            {activity.screenshot && (
              <div className="space-y-2">
                <h4 className="text-xs font-medium text-red-900">Screenshot at Error</h4>
                <Image
                  src={activity.screenshot}
                  alt="Error screenshot"
                  width={800}
                  height={600}
                  className="w-full rounded border border-red-200"
                  unoptimized={true}
                />
              </div>
            )}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

// Main Activity Stream Component
export function ActivityStream({ activities, isLive = false, className }: ActivityStreamProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  // Auto-scroll to bottom when new activities arrive
  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activities, autoScroll]);

  // Group consecutive reasoning activities
  const processedActivities = useMemo(() => {
    const result: Activity[] = [];
    let currentReasoning: Activity | null = null;

    activities.forEach((activity) => {
      if (activity.type === 'reasoning') {
        if (currentReasoning) {
          currentReasoning.content = (currentReasoning.content || '') + '\n' + (activity.content || '');
        } else {
          currentReasoning = { ...activity };
          result.push(currentReasoning);
        }
      } else {
        currentReasoning = null;
        result.push(activity);
      }
    });

    return result;
  }, [activities]);

  // Calculate stats
  const stats = useMemo(() => {
    const explorations = activities.filter(a => a.type === 'exploration').length;
    const testSteps = activities.filter(a => a.type === 'test_step').length;
    const errors = activities.filter(a => a.type === 'error' || a.status === 'failed').length;

    return { explorations, testSteps, errors };
  }, [activities]);

  // Handle scroll to detect if user scrolled up
  const handleScroll = () => {
    if (!scrollRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    const isAtBottom = scrollHeight - scrollTop - clientHeight < 10;
    setAutoScroll(isAtBottom);
  };

  return (
    <div className={cn("flex flex-col h-full bg-white rounded-lg border", className)}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-medium text-gray-900">Activity</h3>
        <div className="flex items-center gap-3">
          {isLive && (
            <Badge variant="destructive" className="text-xs h-5 animate-pulse">
              <Circle className="h-2 w-2 fill-current mr-1" />
              Live
            </Badge>
          )}
          {!autoScroll && activities.length > 5 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAutoScroll(true)}
              className="text-xs h-7 px-2"
            >
              Jump to latest ↓
            </Button>
          )}
        </div>
      </div>

      {/* Activity List */}
      <ScrollArea
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1"
      >
        <div className="p-2 space-y-1">
          {processedActivities.length === 0 ? (
            <div className="text-center py-12 text-gray-500">
              <Brain className="h-6 w-6 mx-auto mb-2 opacity-50" />
              <p className="text-sm">Waiting for activity...</p>
            </div>
          ) : (
            processedActivities.map((activity) => (
              activity.type === 'error' || activity.status === 'failed' ? (
                <DetailedErrorCard key={activity.id} activity={activity} />
              ) : (
                <MinimalActivityCard key={activity.id} activity={activity} />
              )
            ))
          )}
        </div>
      </ScrollArea>

      {/* Minimal Stats Footer */}
      <div className="px-4 py-2 border-t bg-gray-50">
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-3 text-gray-600">
            {stats.explorations > 0 && <span>{stats.explorations} explored</span>}
            {stats.testSteps > 0 && (
              <span className="text-green-600 font-medium">{stats.testSteps} steps</span>
            )}
            {stats.errors > 0 && (
              <span className="text-red-600 font-medium">{stats.errors} errors</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
