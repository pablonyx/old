'use client';

import { StepListItem } from './StepListItem';

interface Step {
  type: string;
  description?: string;
  title?: string;
}

interface ProfessionalStepsSectionProps {
  steps: Step[];
  onStepClick?: (index: number) => void;
}

export function ProfessionalStepsSection({
  steps,
  onStepClick
}: ProfessionalStepsSectionProps) {
  return (
    <div className="space-y-1">
      <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
        STEPS ({steps.length})
      </h3>

      {steps.length > 0 ? (
        <div className="space-y-1">
          {steps.map((step, index) => (
            <StepListItem
              key={index}
              step={step}
              index={index}
              onClick={() => onStepClick?.(index)}
            />
          ))}
        </div>
      ) : (
        <div className="text-center py-8 text-gray-400 text-sm">
          No steps defined yet
        </div>
      )}
    </div>
  );
}
