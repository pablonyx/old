'use client';

import { ChevronRight } from 'lucide-react';
import { getStepIcon } from './stepIcons';

interface StepListItemProps {
  step: {
    type: string;
    description?: string;
    title?: string;
  };
  index: number;
  onClick?: () => void;
}

export function StepListItem({ step, index, onClick }: StepListItemProps) {
  const IconComponent = getStepIcon(step.type);

  // Use title if available, otherwise description, otherwise fallback
  const displayText = step.title || step.description || `${step.type} step`;

  return (
    <div
      className="flex items-center gap-3 py-2 px-3 rounded-md hover:bg-gray-50 transition-colors cursor-pointer group"
      onClick={onClick}
    >
      {/* Icon */}
      <IconComponent className="text-gray-500 w-4 h-4 flex-shrink-0" />

      {/* Number */}
      <span className="text-gray-400 text-sm font-medium w-4 text-right flex-shrink-0">
        {index + 1}.
      </span>

      {/* Description */}
      <span className="text-gray-800 text-sm flex-1 truncate">
        {displayText}
      </span>

      {/* Hover indicator */}
      <ChevronRight className="w-4 h-4 text-gray-300 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
    </div>
  );
}
