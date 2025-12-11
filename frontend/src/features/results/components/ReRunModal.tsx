import React, { useState } from 'react';
import { Button } from '@/shared/ui';
import { X, RefreshCw, Zap, Gauge, Presentation } from 'lucide-react';

import { cn } from '@/lib/utils';
import { RunRequestPayload } from '@/generated';

interface ExecutionOption {
  id: 'standard' | 'fast' | 'demo';
  name: string;
  description: string;
  icon: React.ReactNode;
  typingSpeed: 'human' | 'fast' | 'instant';
  stepDelayMs?: number;
}

const executionOptions: ExecutionOption[] = [
  {
    id: 'standard',
    name: 'Standard',
    description: 'Normal execution with realistic typing',
    icon: <Gauge className="w-5 h-5" />,
    typingSpeed: 'human',
  },
  {
    id: 'fast',
    name: 'Fast',
    description: 'Quick execution for debugging',
    icon: <Zap className="w-5 h-5" />,
    typingSpeed: 'instant',
  },
  {
    id: 'demo',
    name: 'Demo Mode',
    description: 'Slower execution for presentations',
    icon: <Presentation className="w-5 h-5" />,
    typingSpeed: 'human',
    stepDelayMs: 1500,
  },
];

interface ReRunModalProps {
  runName?: string;
  environmentId?: number;
  onClose: () => void;
  onSubmit: (payload: RunRequestPayload) => Promise<void>;
  isSubmitting?: boolean;
}

export function ReRunModal({
  runName,
  environmentId,
  onClose,
  onSubmit,
  isSubmitting = false,
}: ReRunModalProps) {
  const [selectedOption, setSelectedOption] = useState<ExecutionOption>(executionOptions[0]);

  const handleSubmit = async () => {
    const executionContext = {
      mode: selectedOption.id,
      typing_speed: selectedOption.typingSpeed,
      ...(selectedOption.stepDelayMs && { step_delay_ms: selectedOption.stepDelayMs }),
    };

    await onSubmit({
      environment_id: environmentId,
      expand_scenarios: false,
      execution_context: executionContext,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="bg-white rounded-lg max-w-md w-full shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-gray-900">Re-run Test</h2>
            <button
              onClick={onClose}
              className="p-1 rounded-md hover:bg-gray-100 transition-colors"
              disabled={isSubmitting}
            >
              <X className="w-5 h-5 text-gray-400" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          <div className="space-y-2">
            <p className="text-sm text-gray-600">
              Choose how you want to re-run <span className="font-medium text-gray-900">{runName || 'this test'}</span>
            </p>
            {environmentId && (
              <p className="text-sm text-gray-500">
                Using the same environment as the current run
              </p>
            )}
          </div>

          {/* Execution Options */}
          <div className="space-y-3">
            {executionOptions.map((option) => (
              <button
                key={option.id}
                onClick={() => setSelectedOption(option)}
                disabled={isSubmitting}
                className={cn(
                  "w-full p-4 rounded-lg border-2 text-left transition-all",
                  "hover:border-gray-300 hover:bg-gray-50",
                  selectedOption.id === option.id
                    ? "border-blue-500 bg-blue-50"
                    : "border-gray-200 bg-white"
                )}
              >
                <div className="flex items-start gap-3">
                  <div className={cn(
                    "p-2 rounded-md",
                    selectedOption.id === option.id
                      ? "bg-blue-100 text-blue-600"
                      : "bg-gray-100 text-gray-600"
                  )}>
                    {option.icon}
                  </div>
                  <div className="flex-1">
                    <div className="font-medium text-gray-900">{option.name}</div>
                    <div className="text-sm text-gray-500 mt-0.5">{option.description}</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-end gap-3">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="gap-2"
          >
            <RefreshCw className={cn("w-4 h-4", isSubmitting && "animate-spin")} />
            {isSubmitting ? 'Re-running...' : 'Re-run Test'}
          </Button>
        </div>
      </div>
    </div>
  );
}
