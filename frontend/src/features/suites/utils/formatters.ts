import { RunStatusEnum } from '@/generated';

/**
 * Format status text for display
 */
export function formatStatus(status: RunStatusEnum | undefined): string {
  if (!status) return '';

  const statusMap: Record<RunStatusEnum, string> = {
    [RunStatusEnum.Success]: 'Success',
    [RunStatusEnum.Failed]: 'Failed',
    [RunStatusEnum.Flaky]: 'Flaky',
    [RunStatusEnum.NotRun]: 'Not Run'
  };

  return statusMap[status] || status;
}

/**
 * Get status color classes for badges
 */
export function getStatusColorClasses(status: RunStatusEnum | undefined): {
  bg: string;
  text: string;
  border: string;
} {
  switch (status) {
    case RunStatusEnum.Success:
      return {
        bg: 'bg-green-50',
        text: 'text-green-700',
        border: 'border-green-200'
      };
    case RunStatusEnum.Failed:
      return {
        bg: 'bg-red-50',
        text: 'text-red-700',
        border: 'border-red-200'
      };
    case RunStatusEnum.Flaky:
      return {
        bg: 'bg-amber-50',
        text: 'text-amber-700',
        border: 'border-amber-200'
      };
    case RunStatusEnum.NotRun:
    default:
      return {
        bg: 'bg-gray-50',
        text: 'text-gray-700',
        border: 'border-gray-200'
      };
  }
}
