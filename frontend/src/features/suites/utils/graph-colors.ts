/**
 * Centralized color system for suite dependency graphs
 * Uses a more muted, professional color palette
 */

export const graphColors = {
  // Node types
  authModule: {
    bg: 'bg-slate-50',
    border: 'border-slate-400',
    icon: 'text-slate-600',
    title: 'text-slate-900',
    subtitle: 'text-slate-700',
    legendBg: 'bg-slate-400',
  },

  dependency: {
    bg: 'bg-blue-50',
    border: 'border-blue-400',
    icon: 'text-blue-600',
    title: 'text-blue-900',
    subtitle: 'text-blue-700',
    legendBg: 'bg-blue-400',
  },

  test: {
    bg: 'bg-gray-50',
    border: 'border-gray-300',
    title: 'text-gray-900',
    subtitle: 'text-gray-600',
    legendBg: 'bg-gray-300',
  },

  // Status indicators
  status: {
    passed: 'text-blue-500',
    failed: 'text-red-500',
    running: 'text-amber-500',
  },

  // Edge colors
  edge: {
    default: '#94a3b8', // slate-400
    highlighted: '#3b82f6', // blue-500
  },
} as const;
