/**
 * Centralized color system for QA suite components
 * Replaces scattered green, yellow, and purple colors with a cohesive palette
 */

export const qaColors = {
  // Status colors
  success: 'text-blue-600',
  successBg: 'bg-blue-50 text-blue-700',
  successBorder: 'border-blue-200',
  successIcon: 'text-blue-600',

  warning: 'text-orange-600',
  warningBg: 'bg-orange-50 text-orange-700',
  warningBorder: 'border-orange-200',
  warningIcon: 'text-orange-600',

  error: 'text-red-600',
  errorBg: 'bg-red-50 text-red-700',
  errorBorder: 'border-red-200',
  errorIcon: 'text-red-600',

  info: 'text-gray-600',
  infoBg: 'bg-gray-50 text-gray-700',
  infoBorder: 'border-gray-200',
  infoIcon: 'text-gray-600',

  // Severity colors (for bugs)
  severity: {
    critical: {
      bg: 'bg-red-100',
      text: 'text-red-800',
      border: 'border-red-200',
      darkBg: 'dark:bg-red-900',
      darkText: 'dark:text-red-100',
      darkBorder: 'dark:border-red-800',
      indicator: 'bg-red-500',
    },
    high: {
      bg: 'bg-orange-100',
      text: 'text-orange-800',
      border: 'border-orange-200',
      darkBg: 'dark:bg-orange-900',
      darkText: 'dark:text-orange-100',
      darkBorder: 'dark:border-orange-800',
      indicator: 'bg-orange-500',
    },
    medium: {
      bg: 'bg-orange-50',
      text: 'text-orange-700',
      border: 'border-orange-200',
      darkBg: 'dark:bg-orange-900',
      darkText: 'dark:text-orange-100',
      darkBorder: 'dark:border-orange-800',
      indicator: 'bg-orange-400',
    },
    low: {
      bg: 'bg-gray-100',
      text: 'text-gray-700',
      border: 'border-gray-200',
      darkBg: 'dark:bg-gray-800',
      darkText: 'dark:text-gray-100',
      darkBorder: 'dark:border-gray-700',
      indicator: 'bg-gray-400',
    },
  },

  // Persona colors (more muted, professional palette)
  personas: {
    careful_reader: {
      text: 'text-blue-600',
      bg: 'bg-blue-50',
      icon: 'text-blue-500',
    },
    speed_demon: {
      text: 'text-red-600',
      bg: 'bg-red-50',
      icon: 'text-red-500',
    },
    chaos_user: {
      text: 'text-orange-600',
      bg: 'bg-orange-50',
      icon: 'text-orange-500',
    },
  },

  // Confidence score colors
  confidence: {
    high: 'bg-blue-50 text-blue-700',
    medium: 'bg-orange-50 text-orange-700',
    low: 'bg-gray-100 text-gray-700',
  },

  // Special UI states
  demoMode: 'bg-indigo-50 text-indigo-700',
  expected: 'text-blue-700',
  actual: 'text-gray-700',

  // Flow success matrix colors
  flowMatrix: {
    success: 'bg-blue-50 dark:bg-blue-900 text-blue-700 dark:text-blue-100',
    partial: 'bg-orange-50 dark:bg-orange-900 text-orange-700 dark:text-orange-100',
    failure: 'bg-red-50 dark:bg-red-900 text-red-700 dark:text-red-100',
  },
} as const;

// Type-safe severity type
export type Severity = keyof typeof qaColors.severity;

// Helper function for severity colors
export function getSeverityColors(severity: Severity) {
  return qaColors.severity[severity];
}

// Helper function for confidence colors
export function getConfidenceColors(confidence: number) {
  if (confidence >= 0.8) return qaColors.confidence.high;
  if (confidence >= 0.5) return qaColors.confidence.medium;
  return qaColors.confidence.low;
}

// Helper function for persona colors
export function getPersonaColors(persona: 'careful_reader' | 'speed_demon' | 'chaos_user') {
  return qaColors.personas[persona];
}

// Helper function for status colors
export function getStatusColors(status: 'success' | 'warning' | 'error' | 'info') {
  return {
    text: qaColors[status],
    bg: qaColors[`${status}Bg`],
    border: qaColors[`${status}Border`],
    icon: qaColors[`${status}Icon`],
  };
}

// Helper function to get flow matrix colors
export function getFlowMatrixColors(successRate: number) {
  if (successRate >= 0.9) return qaColors.flowMatrix.success;
  if (successRate >= 0.5) return qaColors.flowMatrix.partial;
  return qaColors.flowMatrix.failure;
}
