import React from 'react';
import { cn } from '@/shared/utils';
import { LucideIcon } from 'lucide-react';
import { TableRow, TableCell } from './table';
import { Button } from './button';

export interface TableEmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: {
    label: string;
    onClick: () => void;
    variant?: 'default' | 'outline' | 'ghost';
  };
  colSpan: number;
  className?: string;
}

export function TableEmptyState({
  icon: Icon,
  title,
  description,
  action,
  colSpan,
  className,
}: TableEmptyStateProps) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className={cn('text-center', className)}>
        <div className="py-8 px-4">
          {Icon && (
            <Icon className="mx-auto h-10 w-10 text-muted-foreground mb-3" strokeWidth={1} />
          )}
          <div className="text-base font-medium text-foreground mb-1">{title}</div>
          {description && (
            <div className="text-sm text-muted-foreground max-w-md mx-auto mb-4">
              {description}
            </div>
          )}
          {action && (
            <Button
              onClick={action.onClick}
              variant={action.variant || 'outline'}
              size="sm"
            >
              {action.label}
            </Button>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}
