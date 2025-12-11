'use client';

import { useState } from 'react';
import {
  CheckCircle2, XCircle, Loader2, X, Brain, Search,
  Globe, MousePointer, Keyboard, Clock, CheckCircle, Code, MessageSquare,
  Upload, ChevronDownSquare, Copy, ClipboardPaste, RefreshCw, Cookie,
  Hand, ArrowUpDown, Archive, ArrowLeft, ArrowRight,
  Timer
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface Substep {
  verb: string;
  args?: Record<string, any>;
  reasoning?: string;
  status?: 'pending' | 'running' | 'completed' | 'failed';
}

interface SubstepCardProps {
  content: string;
  substep: Substep;
  isLast: boolean;
  isRunning?: boolean;
  currentExecutingIndex?: number;
  index?: number;
  onDelete?: () => void;
  canDelete?: boolean;
  isThinking?: boolean;
}

// Get icon for step type
function getStepIcon(verb: string): React.ReactNode {
  const iconProps = { className: 'w-4 h-4' };

  switch (verb) {
    case 'NAVIGATE':
    case 'GOTO':
      return <Globe {...iconProps} />;
    case 'CLICK':
      return <MousePointer {...iconProps} />;
    case 'TYPE':
      return <Keyboard {...iconProps} />;
    case 'WAIT':
      return <Timer {...iconProps} />;
    case 'WAIT_FOR_URL':
      return <Clock {...iconProps} />;
    case 'ELEMENT_CHECK':
    case 'PAGE_CHECK':
      return <CheckCircle {...iconProps} />;
    case 'AI_ASSERTION':
    case 'JS_ASSERT':
      return <Code {...iconProps} />;
    case 'SCROLL':
      return <ArrowUpDown {...iconProps} />;
    case 'SELECT':
      return <ChevronDownSquare {...iconProps} />;
    case 'HOVER':
      return <Hand {...iconProps} />;
    case 'FILE_UPLOAD':
      return <Upload {...iconProps} />;
    case 'STORE':
      return <Archive {...iconProps} />;
    case 'COPY':
      return <Copy {...iconProps} />;
    case 'PASTE':
      return <ClipboardPaste {...iconProps} />;
    case 'RELOAD':
      return <RefreshCw {...iconProps} />;
    case 'BROWSER_BACK':
      return <ArrowLeft {...iconProps} />;
    case 'BROWSER_FORWARD':
      return <ArrowRight {...iconProps} />;
    case 'COOKIE':
      return <Cookie {...iconProps} />;
    case 'THINKING':
      return <Brain className="w-4 h-4 text-blue-400 animate-pulse" />;
    case 'ANALYZING':
      return <Search className="w-4 h-4 text-purple-400 animate-pulse" />;
    case 'PLANNING':
      return <MessageSquare className="w-4 h-4 text-green-400 animate-pulse" />;
    default:
      return <div className="w-4 h-4 rounded-full border-2 border-gray-300" />;
  }
}

// Get user-friendly action titles
function getActionTitle(verb: string): string {
  const actionTitles: Record<string, string> = {
    'NAVIGATE': 'Navigate',
    'GOTO': 'Go to',
    'CLICK': 'Click',
    'TYPE': 'Type',
    'WAIT': 'Wait',
    'WAIT_FOR_URL': 'Wait for URL',
    'ELEMENT_CHECK': 'Check element',
    'PAGE_CHECK': 'Check page',
    'AI_ASSERTION': 'AI verify',
    'JS_ASSERT': 'JS assert',
    'SCROLL': 'Scroll',
    'SELECT': 'Select',
    'HOVER': 'Hover',
    'FILE_UPLOAD': 'Upload',
    'STORE': 'Store',
    'COPY': 'Copy',
    'PASTE': 'Paste',
    'RELOAD': 'Reload',
    'BROWSER_BACK': 'Back',
    'BROWSER_FORWARD': 'Forward',
    // AI thinking/analyzing steps
    'THINKING': 'AI thinking',
    'ANALYZING': 'Analyzing',
    'PLANNING': 'Planning',
  };
  return actionTitles[verb] || verb.replace(/_/g, ' ').toLowerCase();
}

// Extract key details from substep args
function getActionDetails(substep: Substep): string {
  const { verb, args } = substep;

  // For thinking/analyzing steps, show the reasoning directly
  if (verb === 'THINKING' || verb === 'ANALYZING' || verb === 'PLANNING') {
    return '';  // We'll show the reasoning in the main content area
  }

  switch (verb) {
    case 'NAVIGATE':
    case 'GOTO':
      return args?.url || '';

    case 'CLICK':
      return args?.targetDescription || args?.selector || '';

    case 'TYPE':
      const text = args?.value || args?.text || '';
      const target = args?.targetDescription || args?.selector || '';
      return text && target ? `"${text}" into ${target}` : text || target;

    case 'WAIT':
      return args?.timeout ? `${args.timeout}ms` : '';

    case 'WAIT_FOR_URL':
      return args?.pattern || '';

    case 'ELEMENT_CHECK':
      return args?.targetDescription || args?.selector || '';

    case 'PAGE_CHECK':
    case 'AI_ASSERTION':
      return args?.assertion || args?.value || '';

    case 'JS_ASSERT':
      return args?.code ? 'Custom JavaScript' : '';

    case 'SCROLL':
      const direction = args?.direction || 'down';
      const amount = args?.amount || '';
      return `${direction} ${amount}`;

    case 'SELECT':
      const option = args?.optionText || args?.optionValue || args?.optionIndex;
      return `"${option}" from ${args?.targetDescription || ''}`;

    case 'HOVER':
      return args?.targetDescription || args?.selector || '';

    case 'FILE_UPLOAD':
      const fileCount = args?.files?.length || 0;
      return `${fileCount} file(s) to ${args?.targetDescription || ''}`;

    case 'STORE':
      return `${args?.variableName || ''} = ${args?.extractionMethod || 'value'}`;

    default:
      // Try to find the most relevant arg
      if (args?.targetDescription) return args.targetDescription;
      if (args?.selector) return args.selector;
      if (args?.value) return args.value;
      if (args?.text) return args.text;
      return '';
  }
}

// Get status for substep based on execution state
function getSubstepStatus(
  index: number,
  isRunning: boolean,
  currentExecutingIndex?: number,
  explicitStatus?: string
): 'pending' | 'running' | 'completed' | 'failed' {
  if (explicitStatus) return explicitStatus as any;

  if (!isRunning) return 'completed';

  if (currentExecutingIndex === undefined) return 'pending';

  if (index < currentExecutingIndex) return 'completed';
  if (index === currentExecutingIndex) return 'running';
  return 'pending';
}

export function SubstepCard({
  content,
  substep,
  isRunning = false,
  currentExecutingIndex,
  index = 0,
  onDelete,
  canDelete = false
}: SubstepCardProps) {
  const status = getSubstepStatus(index, isRunning, currentExecutingIndex, substep.status);
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div className="relative mb-2">
      {/* Horizontal connection line */}
      <div className="absolute -left-8 top-4 w-8 h-px bg-gray-200" />


      {/* Substep card */}
      <div
        className={cn(
          "ml-4 px-2.5 py-2 bg-gray-50/50 border border-gray-100 rounded-md transition-all duration-200",
          "hover:border-gray-200 hover:bg-gray-50",
          status === 'running' && "border-blue-200 bg-blue-50/30 animate-pulse",
          status === 'failed' && "border-red-200 bg-red-50/30"
        )}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <div className="flex items-center gap-2">
          {/* Step type icon */}
          <div className="flex-shrink-0 text-gray-500">
            {getStepIcon(substep.verb)}
          </div>

          <div className="flex-1 min-w-0">
            {/* Action title and details in one line */}
            <div className="text-sm text-gray-700 flex items-center gap-1.5">
              <span className="text-xs font-medium">{content || getActionTitle(substep.verb)}</span>
              {/* <span className="font-medium">{getActionTitle(substep.verb)}</span> */}

              {getActionDetails(substep) && (
                <>
                  <span className="text-gray-400">·</span>
                  <span className="text-gray-500 truncate">{getActionDetails(substep)}</span>
                </>
              )}
            </div>

            {/* Reasoning (only for thinking steps) */}
            {substep.reasoning && (substep.verb === 'THINKING' || substep.verb === 'ANALYZING' || substep.verb === 'PLANNING') && (
              <div className="text-xs text-gray-500 mt-0.5">
                {content}
              </div>
            )}


          </div>
          {canDelete && onDelete && isHovered && (
            <div className="flex-shrink-0 cursor-pointer -my-4 ">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
                className="rounded hover:bg-red-50 hover:text-red-600 transition-colors duration-150"
                title="Remove this substep"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Status indicator */}
          <div className="flex-shrink-0">
            {status === 'completed' && (
              <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
            )}
            {status === 'running' && (
              <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin" />
            )}
            {status === 'failed' && (
              <XCircle className="w-3.5 h-3.5 text-red-500" />
            )}
            {status === 'pending' && (
              <div className="w-3.5 h-3.5 rounded-full border border-gray-300" />
            )}
          </div>

          {/* Delete button - only show on hover when deletion is allowed */}

        </div>
      </div>
    </div>
  );
}
