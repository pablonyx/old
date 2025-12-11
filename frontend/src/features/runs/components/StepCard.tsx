'use client';

import React from 'react';
import { CheckCircle2, XCircle, AlertCircle, Clock, Code, MousePointer, Eye, Database, Wrench, Pencil } from 'lucide-react';
import { cn } from '@/lib/utils';

interface StepCardProps {
  step: any;
  index: number;
  isSelected: boolean;
  onClick: () => void;
}

const stepTypeIcons: Record<string, React.ReactNode> = {
  click: <MousePointer className="w-3.5 h-3.5" />,
  type: <Pencil className="w-3.5 h-3.5" />,
  assert: <Eye className="w-3.5 h-3.5" />,
  wait: <Clock className="w-3.5 h-3.5" />,
  script: <Code className="w-3.5 h-3.5" />,
  store: <Database className="w-3.5 h-3.5" />,
};

const statusIcons = {
  passed: <CheckCircle2 className="w-4 h-4 text-green-500" />,
  failed: <XCircle className="w-4 h-4 text-red-500" />,
  error: <AlertCircle className="w-4 h-4 text-yellow-500" />,
  skipped: <AlertCircle className="w-4 h-4 text-gray-400" />,
};

export function StepCard({ step, index, isSelected, onClick }: StepCardProps) {
  const getStepDescription = () => {
    // First check if we have a description from the backend
    if (step.description) {
      return step.description;
    }

    if (step.action) {
      // Extract the main action from the step
      const action = step.action;
      switch (action.type) {
        case 'click':
          return `Click on ${action.targetDescription || action.selector || action.target || 'element'}`;
        case 'type':
          const typeValue = action.text || action.value || '';
          const typeTarget = action.targetDescription || action.selector || 'field';
          return typeValue ? `Type "${typeValue}" into ${typeTarget}` : `Type into ${typeTarget}`;
        case 'assert':
          return `Assert ${action.assertion || action.condition || 'condition'}`;
        case 'wait':
          return `Wait ${action.duration || action.timeout || ''}ms`;
        case 'script':
          return `Execute script`;
        case 'store':
          return `Store ${action.variableName || action.variable || 'value'}`;
        case 'navigate':
          return `Navigate to ${action.url || 'URL'}`;
        case 'screenshot':
          return `Take screenshot`;
        case 'hover':
          return `Hover over ${action.targetDescription || action.selector || 'element'}`;
        case 'select':
          const selectValue = action.value || action.text || '';
          const selectTarget = action.targetDescription || action.selector || 'dropdown';
          return selectValue ? `Select "${selectValue}" from ${selectTarget}` : `Select from ${selectTarget}`;
        default:
          return action.description || action.type || 'Action';
      }
    }

    // Fallback to step name/description
    return step.name || step.stepType || `Step ${index + 1}`;
  };

  const getDuration = () => {
    if (step.duration) {
      return step.duration > 1000
        ? `${(step.duration / 1000).toFixed(1)}s`
        : `${step.duration}ms`;
    }
    return null;
  };

  return (
    <div
      onClick={onClick}
      className={cn(
        "group relative px-4 py-3 rounded-lg border cursor-pointer transition-all",
        "hover:shadow-sm hover:border-gray-300 dark:hover:border-gray-700",
        isSelected
          ? "bg-primary/5 border-primary shadow-sm"
          : "bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700"
      )}
    >
      <div className="flex items-start gap-3">
        {/* Step Number */}
        {/* <div className={cn(
          "flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium",
          isSelected
            ? "bg-primary text-primary-foreground"
            : "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
        )}>
          {index + 1}
        </div> */}

        {/* Step Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            {step.action?.type && stepTypeIcons[step.action.type] && (
              <span className="text-gray-500 dark:text-gray-400">
                {stepTypeIcons[step.action.type]}
              </span>
            )}
            <p className={cn(
              "text-sm font-medium",
              isSelected ? "text-gray-900 dark:text-gray-100" : "text-gray-700 dark:text-gray-300"
            )}>
              {getStepDescription()}
            </p>
          </div>

          {/* Step Details */}
          <div className="flex items-center gap-3">
            <span className="text-xs text-gray-500 dark:text-gray-400">
              Step #{step.stepId?.slice(-8) || index + 1}
            </span>
            {getDuration() && (
              <>
                <span className="text-xs text-gray-400 dark:text-gray-600">•</span>
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {getDuration()}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Status Icon */}
        <div className="flex-shrink-0 flex items-center gap-2">
          {statusIcons[step.status as keyof typeof statusIcons] || statusIcons.skipped}
          {/* Healing Badge */}
          {step.healed && (
            <div className="flex items-center gap-1 px-2 py-0.5 bg-blue-100 dark:bg-blue-900 rounded-full" title={`Healed (${step.healing_confidence ? (step.healing_confidence * 100).toFixed(0) : '?'}%): ${step.healing_reason || 'Selector updated'}`}>
              <Wrench className="w-3 h-3 text-blue-600 dark:text-blue-400" />
              <span className="text-xs font-medium text-blue-600 dark:text-blue-400">Healed</span>
            </div>
          )}
        </div>
      </div>

      {/* Error Preview */}
      {step.status === 'failed' && step.error && (
        <div className="mt-2 text-xs text-red-600 dark:text-red-400 pl-10">
          {step.error.message || step.error}
        </div>
      )}
    </div>
  );
}
