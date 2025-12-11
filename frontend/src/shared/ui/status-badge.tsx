import { cn } from '@/lib/utils';

type StatusType = 'success' | 'failed' | 'flaky' | 'not_run' | 'system_error';

const statusConfig = {
  success: {
    bg: 'bg-green-100',
    text: 'text-green-800',
    label: 'Success',
  },
  failed: {
    bg: 'bg-red-100',
    text: 'text-red-800',
    label: 'Failed',
  },
  flaky: {
    bg: 'bg-yellow-100',
    text: 'text-yellow-800',
    label: 'Flaky',
  },
  not_run: {
    bg: 'bg-gray-100',
    text: 'text-gray-800',
    label: 'Not Run',
  },
  system_error: {
    bg: 'bg-amber-100',
    text: 'text-amber-800',
    label: 'System Error',
  },
};

interface StatusBadgeProps {
  status: StatusType;
  label?: string;
  className?: string;
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const config = statusConfig[status];

  return (
    <span
      className={cn(
        'inline-flex rounded-full px-2 text-xs leading-5 font-semibold',
        config.bg,
        config.text,
        className
      )}
    >
      {label || config.label}
    </span>
  );
}
