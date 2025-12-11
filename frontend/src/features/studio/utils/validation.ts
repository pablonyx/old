import type { StepDraft } from '@/generated';

export interface StepValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

export interface ValidationSummary {
  isValid: boolean;
  incompleteSteps: Array<{
    stepId: string;
    stepType: string;
    title: string;
    errors: string[];
  }>;
  totalErrors: number;
}

/**
 * Validates a single step for completeness
 */
export function validateStep(step: StepDraft): StepValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const payload = step.payload;
  const stepType = step.type;

  // Check for pending/uncompiled natural language steps
  if (stepType === 'PENDING' || (payload.creationMode === 'natural' && !payload.isCompiled)) {
    errors.push('Natural language step needs to be compiled');
    return { isValid: false, errors, warnings };
  }

  // Validate based on step type
  switch (stepType) {
    case 'CLICK':
      // Check if using coordinates mode
      if (payload.targetType === 'coordinates') {
        // For coordinate mode, we need x and y values
        if (payload.x === undefined || payload.y === undefined) {
          errors.push('X and Y coordinates are required when using coordinate mode');
        }
      } else {
        // For element mode (default), we need a selector
        if (!payload.targetDescription?.trim() && !payload.playwright?.locator?.trim()) {
          errors.push('Click target is required');
        }
      }
      break;

    case 'TYPE':
      if (!payload.targetDescription?.trim() && !payload.playwright?.locator?.trim()) {
        errors.push('Input field target is required');
      }
      if (!payload.value?.trim() && !payload?.text?.trim()) {
        errors.push('Text to type is required');
      }
      break;

    case 'ELEMENT_CHECK':
      if (!payload.targetDescription?.trim() && !payload.playwright?.locator?.trim()) {
        errors.push('Element to check is required');
      }
      if (payload.assertionType === 'ELEMENT_TEXT' && !payload.expectedValue?.trim()) {
        errors.push('Expected text value is required');
      }
      if (payload.assertionType === 'ELEMENT_ATTRIBUTE') {
        if (!payload.attributeName?.trim()) {
          errors.push('Attribute name is required');
        }
        if (!payload.expectedValue?.trim()) {
          errors.push('Expected attribute value is required');
        }
      }
      if (payload.assertionType === 'ELEMENT_STATE' && !payload.elementState?.trim()) {
        errors.push('Element state is required');
      }
      break;

    case 'FILE_UPLOAD':
      if (!payload.targetDescription?.trim() && !payload.playwright?.locator?.trim()) {
        errors.push('File input target is required');
      }
      if (!payload.files || payload.files.length === 0) {
        errors.push('At least one file must be selected');
      }
      break;

    case 'NAVIGATE':
      if (!payload.url?.trim()) {
        errors.push('URL is required');
      } else {
        try {
          // new URL(payload.url);
        } catch {
          errors.push('Invalid URL format');
        }
      }
      break;

    case 'JS_ASSERT':
      if (!payload.code?.trim()) {
        errors.push('JavaScript code is required');
      }
      break;

    case 'AI_ASSERTION':
      if (!payload.assertion?.trim()) {
        errors.push('Assertion description is required');
      }
      break;

    case 'WAIT_FOR_URL':
      if (!payload.pattern?.trim()) {
        errors.push('URL pattern is required');
      }
      break;

    case 'PAGE_CHECK':
      if (!payload.value?.trim()) {
        errors.push('Text to check is required');
      }
      break;

    case 'STEP_MODULE':
      if (!payload.moduleSlug || payload.moduleSlug.trim() === '') {
        errors.push('Module selection is required');
      }
      break;

    // Add more validations for other step types as needed
  }

  // Add warnings for best practices
  if (payload.title?.startsWith('New ') || !payload.title?.trim()) {
    warnings.push('Consider adding a descriptive title');
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings
  };
}

/**
 * Validates all steps in a test
 */
export function validateAllSteps(steps: StepDraft[]): ValidationSummary {
  const incompleteSteps: ValidationSummary['incompleteSteps'] = [];
  let totalErrors = 0;

  for (const step of steps) {
    const validation = validateStep(step);

    if (!validation.isValid) {
      incompleteSteps.push({
        stepId: step.payload.id,
        stepType: step.type,
        title: step.payload.title || `Step ${steps.indexOf(step) + 1}`,
        errors: validation.errors
      });
      totalErrors += validation.errors.length;
    }
  }

  return {
    isValid: incompleteSteps.length === 0,
    incompleteSteps,
    totalErrors
  };
}

/**
 * Get a user-friendly message for validation errors
 */
export function getValidationMessage(validation: ValidationSummary): string {
  if (validation.isValid) {
    return '';
  }

  const stepCount = validation.incompleteSteps.length;
  const stepWord = stepCount === 1 ? 'step' : 'steps';

  let message = `Cannot save test: ${stepCount} ${stepWord} need to be completed.\n\n`;

  validation.incompleteSteps.forEach((step, index) => {
    message += `${index + 1}. ${step.title} (${step.stepType}):\n`;
    step.errors.forEach(error => {
      message += `   - ${error}\n`;
    });
  });

  return message.trim();
}

/**
 * Check if a step has a valid selector/locator
 */
export function hasValidSelector(payload: any): boolean {
  return !!(
    payload.targetDescription?.trim() ||
    payload.playwright?.locator?.trim() ||
    payload.cache?.selector?.trim()
  );
}
