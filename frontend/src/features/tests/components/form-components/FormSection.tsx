import { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface FormSectionProps {
  title: string;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}

export function FormSection({ title, optional = false, children, className }: FormSectionProps) {
  return (
    <div className={cn("space-y-3", className)}>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-700">
          {title}
        </h3>
        {optional && <span className="text-xs text-gray-500">(Optional)</span>}
        <div className="h-px bg-gray-200" />
      </div>
      <div className="space-y-4">
        {children}
      </div>
    </div>
  );
}
