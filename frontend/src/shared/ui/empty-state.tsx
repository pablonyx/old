import React from 'react';
import { cn } from '@/shared/utils';
import { LucideIcon } from 'lucide-react';
import { Button } from './button';
import { Card } from './card';

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: {
    label: string;
    onClick: () => void;
    variant?: 'default' | 'outline' | 'ghost';
  };
  variant?: 'card' | 'minimal' | 'dashed' | 'subtle' | 'centered';
  clickable?: boolean;
  onCardClick?: () => void;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  variant = 'subtle',
  clickable = false,
  onCardClick,
  className,
  size = 'md',
}: EmptyStateProps) {
  const sizeClasses = {
    sm: {
      padding: 'py-8 px-4',
      icon: 'h-8 w-8',
      title: 'text-base',
      description: 'text-xs',
      spacing: 'mb-3',
    },
    md: {
      padding: 'py-12 px-4',
      icon: 'h-12 w-12',
      title: 'text-lg',
      description: 'text-sm',
      spacing: 'mb-4',
    },
    lg: {
      padding: 'py-16 px-4',
      icon: 'h-16 w-16',
      title: 'text-xl',
      description: 'text-base',
      spacing: 'mb-6',
    },
  };

  const sizes = sizeClasses[size];

  const content = (
    <div className={cn('flex flex-col items-center justify-center text-center', sizes.padding)}>
      {Icon && (
        <Icon className={cn(sizes.icon, 'text-muted-foreground', sizes.spacing)} strokeWidth={1} />
      )}
      <h3 className={cn(sizes.title, 'font-medium text-foreground mb-2')}>{title}</h3>
      {description && (
        <p className={cn(sizes.description, 'text-muted-foreground max-w-md', action ? 'mb-6' : '')}>
          {description}
        </p>
      )}
      {action && (
        <Button
          onClick={(e) => {
            e.stopPropagation();
            action.onClick();
          }}
          variant={action.variant || 'default'}
          size={size === 'sm' ? 'sm' : 'default'}
        >
          {action.label}
        </Button>
      )}
    </div>
  );

  if (variant === 'minimal') {
    return <div className={cn('w-full', className)}>{content}</div>;
  }

  if (variant === 'subtle') {
    return (
      <div
        className={cn(
          'w-full rounded-lg bg-muted/50',
          clickable && 'cursor-pointer hover:bg-muted/50 transition-colors',
          className
        )}
        onClick={clickable ? onCardClick : undefined}
      >
        {content}
      </div>
    );
  }

  if (variant === 'centered') {
    return (
      <div
        className={cn(
          'w-full flex items-center justify-center min-h-[200px]',
          clickable && 'cursor-pointer',
          className
        )}
        onClick={clickable ? onCardClick : undefined}
      >
        {content}
      </div>
    );
  }

  if (variant === 'dashed') {
    return (
      <div
        className={cn(
          'w-full border-2 border-dashed border-border rounded-lg',
          clickable && 'cursor-pointer hover:border-muted-foreground/50 transition-colors',
          className
        )}
        onClick={clickable ? onCardClick : undefined}
      >
        {content}
      </div>
    );
  }

  // Default card variant
  return (
    <Card
      className={cn(
        'w-full',
        clickable && 'cursor-pointer hover:bg-muted/50 transition-colors',
        className
      )}
      onClick={clickable ? onCardClick : undefined}
    >
      {content}
    </Card>
  );
}
