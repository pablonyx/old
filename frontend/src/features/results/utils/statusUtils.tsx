import React from 'react';

export const getStatusIcon = (status: string) => {
  const statusConfig = {
    completed: { color: 'bg-green-500', text: 'text-green-700' },
    failed: { color: 'bg-red-500', text: 'text-red-700' },
    running: { color: 'bg-blue-500', text: 'text-blue-700' },
    queued: { color: 'bg-yellow-500', text: 'text-yellow-700' },
    aborted: { color: 'bg-red-500', text: 'text-red-700' },
    system_exception: { color: 'bg-amber-500', text: 'text-amber-700' },
  };

  const config = statusConfig[status as keyof typeof statusConfig] || {
    color: 'bg-gray-500',
    text: 'text-gray-700'
  };

  return (
    <div className={`w-2 h-2 rounded-full ${config.color}`} />
  );
};

export const getStatusText = (status: string): string => {
  const statusLabels = {
    completed: 'Completed',
    failed: 'Failed',
    running: 'Running',
    queued: 'Queued',
    aborted: 'Aborted',
    system_exception: 'System Error',
  };

  return statusLabels[status as keyof typeof statusLabels] || status;
};

export const getStatusStyles = (status: string) => {
  const statusConfig = {
    completed: 'text-green-700',
    failed: 'text-red-700',
    running: 'text-blue-700',
    queued: 'text-yellow-700',
    aborted: 'text-red-700',
    system_exception: 'text-amber-700',
  };

  return statusConfig[status as keyof typeof statusConfig] || 'text-gray-700';
};

export const getTriggerBadge = (trigger: string) => {
  const triggerStyles = {
    manual: 'bg-purple-100 text-purple-800',
    cron: 'bg-indigo-100 text-indigo-800',
    'ci-push': 'bg-orange-100 text-orange-800',
    'ci-pr': 'bg-orange-100 text-orange-800',
  };

  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${triggerStyles[trigger as keyof typeof triggerStyles] || 'bg-gray-100 text-gray-800'}`}>
      {getWorkflowName(trigger)}
    </span>
  );
};

export const getWorkflowName = (trigger: string): string => {
  const workflows = {
    manual: 'Manual Run',
    cron: 'Scheduled Run',
    'ci-push': 'CI Push',
    'ci-pr': 'CI Pull Request',
  };

  return workflows[trigger as keyof typeof workflows] || trigger;
};
