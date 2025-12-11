import { cn } from '@/lib/utils';
import { X } from 'lucide-react';

export interface TagProps {
  text: string;
  color?: 'blue' | 'green' | 'red' | 'yellow' | 'purple' | 'gray' | 'auto';
  size?: 'sm' | 'md';
  className?: string;
  count?: number;
  onClick?: () => void;
  onRemove?: () => void;
  selected?: boolean;
  clickable?: boolean;
}

const colorClasses = {
  blue: 'bg-blue-100 text-blue-800',
  green: 'bg-green-100 text-green-800',
  red: 'bg-red-100 text-red-800',
  yellow: 'bg-yellow-100 text-yellow-800 dark:bg-amber-100 dark:text-amber-800',
  purple: 'bg-purple-100 text-purple-800',
  gray: 'bg-gray-100 text-gray-800',
};

// Get dynamic color based on tag text for visual variety
const getAutoColor = (text: string) => {
  const colors = [
    'bg-blue-100 text-blue-800',
    'bg-green-100 text-green-800',
    'bg-amber-100 text-amber-800',
    'bg-purple-100 text-purple-800',
    'bg-rose-100 text-rose-800',
  ];
  const hash = text.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
  return colors[hash % colors.length];
};

export function Tag({
  text,
  color = 'blue',
  size = 'sm',
  className,
  count,
  onClick,
  onRemove,
  selected = false,
  clickable = false,
}: TagProps) {
  const getColorClasses = () => {
    if (color === 'auto') {
      return getAutoColor(text);
    }
    return colorClasses[color];
  };

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full font-[500]',
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-0.5 text-sm',
        getColorClasses(),
        (onClick || clickable) && 'cursor-pointer hover:opacity-80',
        selected && 'ring-2 ring-offset-1',
        className
      )}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      {text}

      {count !== undefined && <span className="ml-1 text-xs opacity-75">({count})</span>}

      {onRemove && (
        <button
          className="ml-1 rounded-full p-0.5 hover:bg-black/10 focus:ring-2 focus:ring-offset-1 focus:outline-none"
          onClick={e => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={`Remove ${text} tag`}
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </span>
  );
}
