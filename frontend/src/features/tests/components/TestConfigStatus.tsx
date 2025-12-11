import React from 'react';
import { Badge } from '@/shared/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/shared/ui/tooltip';
import { CheckCircle2, Edit3, AlertCircle } from 'lucide-react';
import { ExecutionMode } from '@/generated';

export type TestConfigStatus = 'complete' | 'editing' | 'incomplete';

interface TestConfigStatusProps {
  firstSavedAt: string | null;
  hasDraft: boolean;
  updatedAt?: string | null;
  executionMode?: ExecutionMode;
  hasBusinessLogicDescription?: boolean;
}

export function getTestConfigStatus(
  firstSavedAt: string | null,
  hasDraft: boolean,
  updatedAt?: string | null,
  executionMode?: ExecutionMode,
  hasBusinessLogicDescription?: boolean
): TestConfigStatus {
  // For natural language tests, they're complete if they have a business logic description
  if (executionMode === ExecutionMode.NaturalLanguage) {
    return hasBusinessLogicDescription ? 'complete' : 'incomplete';
  }

  // For step-based tests, they're complete if they have been saved
  const hasBeenSaved = firstSavedAt || updatedAt;

  if (!hasBeenSaved) {
    return 'incomplete';
  }
  if (hasDraft) {
    return 'editing';
  }
  return 'complete';
}

export const TestConfigStatusBadge: React.FC<TestConfigStatusProps> = ({
  firstSavedAt,
  hasDraft,
  updatedAt,
  executionMode,
  hasBusinessLogicDescription,
}) => {
  const status = getTestConfigStatus(firstSavedAt, hasDraft, updatedAt, executionMode, hasBusinessLogicDescription);

  const statusConfig = {
    complete: {
      icon: CheckCircle2,
      label: 'Saved',
      variant: 'success' as const,
      tooltip: 'Test is saved and ready to run',
    },
    editing: {
      icon: Edit3,
      label: 'Editing',
      variant: 'warning' as const,
      tooltip: 'Test has unsaved changes',
    },
    incomplete: {
      icon: AlertCircle,
      label: 'Incomplete',
      variant: 'secondary' as const,
      tooltip: 'Test has not been saved yet',
    },
  };

  const config = statusConfig[status];
  const Icon = config.icon;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant={config.variant} className="text-xs">
            <Icon className="w-3 h-3 mr-1" />
            {config.label}
          </Badge>
        </TooltipTrigger>
        <TooltipContent>
          <p>{config.tooltip}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};
