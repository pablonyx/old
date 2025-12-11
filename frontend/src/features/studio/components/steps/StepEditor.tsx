'use client';

import React from 'react';
import { StepDraft } from '@/generated';
import { useStepFields } from '../../hooks/useStepMeta';
import * as Fields from './fields';
import { Info } from 'lucide-react';
import { useDraftSteps } from '../../context/DraftSteps';
import { useTestDetails } from '../../hooks/useTestDetails';

// Add cn utility function
const cn = (...classes: (string | boolean | undefined)[]) => {
  return classes.filter(Boolean).join(' ');
};

interface StepEditorProps {
  step: StepDraft;
  update: (patch: Record<string, any>) => void;
  isLocatingElement?: boolean;
  hasRealtimeSubsteps?: boolean;
}

export function StepEditor({ step, update, isLocatingElement = false, hasRealtimeSubsteps = false }: StepEditorProps) {
  const fields = useStepFields(step.type);
  const { testSlug } = useDraftSteps();
  const { data: testData } = useTestDetails(testSlug);

  // StepEditor is now a controlled component - no local state
  // All state is managed by the parent through props

  /* Helper to read values directly from step payload */
  const getValue = (fieldName: string) => {
    const payload = step.payload;

    if (fieldName === 'description') return payload.description || '';
    if (fieldName === 'url') return payload.url || '';

    // Handle TYPE step text field mapping (AI generates 'text' but field expects 'value')
    if (step.type === 'TYPE' && fieldName === 'value') {
      return payload.text || payload.value || '';
    }
    if (['text', 'code'].includes(fieldName) && payload.playwright?.options) {
      return payload.playwright.options[fieldName];
    }

    if (fieldName === 'targetDescription' && payload.playwright) {
      return payload.playwright.locator || payload.playwright.targetDescription || '';
    }

    return (payload as any)[fieldName];
  };

  /* Helper: directly call update with changes */
  const updateValue = (fieldName: string, value: any) => {
    let patch: Record<string, any> = {};

    if (fieldName === 'targetDescription') {
      const pw = step.payload.playwright || { command: '', locator: '', options: {} };
      patch = {
        targetDescription: value,
        playwright: { ...pw, locator: value },
        // Clear cache when selector changes to a different value or is emptied
        // This ensures validation state is properly reset
        cache: (!value || value === '' || value !== step.payload.cache?.selector) ? null : step.payload.cache
      };
    } else if (fieldName === 'url') {
      patch = { url: value };
    } else if (step.type === 'TYPE' && fieldName === 'value') {
      /* 🔑 keep payload.text / value in-sync so getValue() returns the edit */
      patch = {
        text: value,             // <-- the field StepEditor reads back
        value,                   // (keep both for safety)
        playwright: {
          ...(step.payload.playwright || { command: '', locator: '', options: {} }),
          options: {
            ...(step.payload.playwright?.options || {}),
            value,
            text: value,
          },
        },
      };
    } else if (['text'].includes(fieldName)) {
      patch = {
        playwright: {
          ...(step.payload.playwright || { command: '', locator: '', options: {} }),
          options: { ...(step.payload.playwright?.options || {}), [fieldName]: value },
        },
      };
    } else if (fieldName === 'code') {
      patch = {
        code: value,
        playwright: {
          ...(step.payload.playwright || { command: '', locator: '', options: {} }),
          options: { ...(step.payload.playwright?.options || {}), [fieldName]: value },
        },
      };
    } else {
      patch = { [fieldName]: value };
    }

    // Call update immediately - parent will handle debouncing
    update(patch);
  };

  // Special handling for AI_NL steps - show mode toggle and cached status
  if (step.type === 'AI_NL') {
    const hasCachedSubsteps = step.payload.cachedSubsteps && step.payload.cachedSubsteps.length > 0;

    return (
      <div className="space-y-3 px-4 pb-4">
        <Fields.TextareaField
          label="Natural Language Objective"
          value={step.payload.objective || ''}
          onChange={(val) => updateValue('objective', val)}
          required={true}
          placeholder="e.g., Login to the application, Add item to cart and checkout"
          rows={3}
          supportsVariables={true}
        />

        {/* Status text */}
        <div className="text-xs space-y-1">
          {!hasCachedSubsteps && !hasRealtimeSubsteps && (
            <p className="text-gray-500">
              → Run this step to generate substeps automatically
            </p>
          )}
          {hasRealtimeSubsteps && !hasCachedSubsteps && (
            <p className="text-amber-600">
              → {step.payload.realtimeSubsteps?.length || 0} substeps generated - Click save icon to reuse them
            </p>
          )}
          {hasCachedSubsteps && step.payload.mode === 'compiled' && (
            <p className="text-green-600">
              → Using {step.payload.cachedSubsteps?.length || 0} saved substeps (runs same way each time)
            </p>
          )}
          {hasCachedSubsteps && step.payload.mode !== 'compiled' && (
            <p className="text-blue-600">
              → {step.payload.cachedSubsteps?.length || 0} substeps saved but AI will generate fresh (toggle &quot;Use cached steps&quot; above)
            </p>
          )}
        </div>

        {/* Remove the mode toggle section - we don't show compiled steps anymore */}

        {/* Convert to Regular Steps Button */}


        {/* Additional AI_NL settings */}
        <div className="space-y-2 pt-2 border-t">
          <Fields.CheckboxField
            label="Include Visual Context"
            value={step.payload.includeVisualContext !== false}
            onChange={(val) => updateValue('includeVisualContext', val)}
          />
          <div>
            <Fields.CheckboxField
              label="Verify Objective Success"
              value={step.payload.verifySuccess === true}
              onChange={(val) => updateValue('verifySuccess', val)}
            />
            <p className="text-xs text-gray-500 mt-1 ml-6">
              When disabled, the step passes as long as execution completes. When enabled, verifies that the objective was actually achieved.
            </p>
          </div>
          {step.payload.verifySuccess && (
            <div>
              <Fields.CheckboxField
                label="Pass When All Actions Succeed"
                value={step.payload.successOnAllActions === true}
                onChange={(val) => updateValue('successOnAllActions', val)}
              />
              <p className="text-xs text-gray-500 mt-1 ml-6">
                When enabled, the step passes if all actions execute successfully, regardless of AI verdict.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Check if a field should be visible based on showWhen conditions
  const isFieldVisible = (field: any) => {
    if (!field.showWhen) return true;

    // Handle showWhen conditions
    for (const [key, expectedValue] of Object.entries(field.showWhen)) {
      const actualValue = step.payload[key];

      if (Array.isArray(expectedValue)) {
        // Field shows if actual value matches ANY in the array
        if (!expectedValue.includes(actualValue)) return false;
      } else if (typeof expectedValue === 'string' && expectedValue.includes(',')) {
        // Handle comma-separated string values (e.g., "ai,text")
        const allowedValues = expectedValue.split(',').map(v => v.trim());
        if (!allowedValues.includes(actualValue)) return false;
      } else {
        // Field shows if actual value matches exactly
        if (actualValue !== expectedValue) return false;
      }
    }

    return true;
  };

  // Render a field based on its type
  const renderField = (field: any, index: number) => {
    // Skip hidden fields
    if (field.kind === 'hidden') return null;

    // Skip title field - it's already shown in the card header
    if (field.name === 'title') return null;

    // Check conditional visibility
    if (!isFieldVisible(field)) return null;

    const value = getValue(field.name);

    // Check for specific UI override (like variable-dropdown)
    if (field.kind === 'variable-dropdown') {
      const suiteId = testData?.test?.suite_id;

      return (
        <Fields.VariableDropdownField
          key={field.name}
          label={field.label}
          value={value as string}
          onChange={(val) => updateValue(field.name, val)}
          suiteId={suiteId ? String(suiteId) : undefined}
          placeholder={field.placeholder}
          defaultValue={(field as any).default}
          required={field.required}
        />
      );
    }

    const fieldComponent = (() => {
      switch (field.kind) {
        case 'string':
          // Special handling for EMAIL_CREATE_INBOX email field
          if (step.type === 'EMAIL_CREATE_INBOX' && field.name === 'email') {
            return (
              <Fields.EmailDomainField
                key={field.name}
                label={field.label}
                value={value}
                onChange={(val) => updateValue(field.name, val)}
                required={field.required}
                placeholder={field.placeholder}
                supportsVariables={field.supportsVariables}
              />
            );
          }

          return (
            <Fields.TextField
              key={field.name}
              label={field.label}
              value={value}
              onChange={(val) => updateValue(field.name, val)}
              required={field.required}
              placeholder={field.placeholder}
              supportsVariables={field.supportsVariables}
            />
          );

        case 'number':
          return (
            <Fields.NumberField
              key={field.name}
              label={field.label}
              value={value as number}
              onChange={(val) => updateValue(field.name, val)}
              required={field.required}
              placeholder={field.placeholder}
            />
          );

        case 'boolean':
          return (
            <Fields.CheckboxField
              key={field.name}
              label={field.label}
              value={value as boolean}
              onChange={(val) => updateValue(field.name, val)}
            />
          );

        case 'selector':
          return (
            <Fields.SelectorField
              key={field.name}
              label={field.label}
              value={value as string}
              onChange={(val) => updateValue(field.name, val)}
              required={field.required}
              stepId={step.payload.id}
              cache={step.payload.cache} // Pass the cache data
              elementDescription={step.payload.elementDescription} // Pass description if available
              isLocatingElement={isLocatingElement}
              onPick={() => {
                // Dispatch the custom event for studio to switch to pick mode
                window.dispatchEvent(
                  new CustomEvent('studio:pick', {
                    detail: { id: step.payload.id, field: field.name }
                  })
                );
              }}
              onFind={async (text) => {
                // Dispatch the custom event for AI finding
                window.dispatchEvent(
                  new CustomEvent('studio:aiFind', {
                    detail: { id: step.payload.id, text, field: field.name }
                  })
                );
              }}
            />
          );

        case 'textarea':
          return (
            <Fields.TextareaField
              key={field.name}
              label={field.label}
              value={value as string}
              onChange={(val) => updateValue(field.name, val)}
              required={field.required}
              placeholder={field.placeholder}
              supportsVariables={field.supportsVariables}
            />
          );

        /* 🆕 enum → dropdown */
        case 'enum':
          return (
            <Fields.SelectField
              key={field.name}
              label={field.label}
              value={value as string}
              options={field.options as string[]}
              onChange={(val) => updateValue(field.name, val)}
              required={field.required}
            />
          );

        /* 🆕 file_library → file picker */
        case 'file_library':
          return (
            <Fields.FileLibraryField
              key={field.name}
              label={field.label}
              value={value as string[]}
              onChange={(val) => updateValue(field.name, val)}
              required={field.required}
              placeholder={field.placeholder}
              availableFiles={testData?.test?.files}
            />
          );

        /* 🆕 step_module → step module selector */
        case 'step_module':
          return (
            <Fields.StepModuleField
              key={field.name}
              value={{
                moduleSlug: step.payload.moduleSlug,
                parameters: step.payload.parameters || {}
              }}
              onChange={(val) => {
                updateValue('moduleSlug', val.moduleSlug);
                updateValue('parameters', val.parameters);
              }}
            />
          );

        default:
          return null;
      }
    })();

    if (!fieldComponent) return null;

    return (
      <div
        key={field.name}
        className={cn(
          "relative animate-in fade-in slide-in-from-bottom-1",
          `animation-delay-${index * 50}`
        )}
      >
        {fieldComponent}
        {field.help && (
          <div className="flex items-start gap-1 mt-1.5">
            <Info size={12} className="text-gray-400 mt-0.5 flex-shrink-0" />
            <p className="text-xs text-gray-500">{field.help}</p>
          </div>
        )}
      </div>
    );
  };

  // Special handling for CLICK steps - use TargetField for unified selector/coordinate UI
  if (step.type === 'CLICK') {
    return (
      <div className="relative">
        <div className="p-4 space-y-3 bg-gradient-to-br from-gray-25 to-white border-t border-gray-100">
          <Fields.TargetField
            label="Click Target"
            value={getValue('targetDescription')}
            onChange={(val) => updateValue('targetDescription', val)}
            targetType={getValue('targetType') || 'description'}
            targetDescription={getValue('targetDescription')}
            x={getValue('x')}
            y={getValue('y')}
            onTargetTypeChange={(type) => updateValue('targetType', type)}
            onCoordinateChange={(newX, newY) => {
              update({ x: newX, y: newY });
            }}
            onSelectorChange={(selector) => updateValue('targetDescription', selector)}
            onPick={() => {
              window.dispatchEvent(
                new CustomEvent('studio:pick', {
                  detail: { id: step.payload.id, field: 'targetDescription' }
                })
              );
            }}
            onPickCoordinate={() => {
              window.dispatchEvent(
                new CustomEvent('studio:pickCoordinate', {
                  detail: { id: step.payload.id }
                })
              );
            }}
            onFind={async (text) => {
              window.dispatchEvent(
                new CustomEvent('studio:aiFind', {
                  detail: { id: step.payload.id, text, field: 'targetDescription' }
                })
              );
            }}
            stepId={step.payload.id}
            cache={step.payload.cache}
            elementDescription={step.payload.elementDescription}
            isLocatingElement={isLocatingElement}
            required={true}
          />

          {/* Render other fields except targetDescription, targetType, x, y */}
          {fields
            .filter((field: any) => !['title', 'targetDescription', 'targetType', 'x', 'y'].includes(field.name))
            .filter((field: any) => field.kind !== 'hidden')
            .map((field: any, index: number) => renderField(field, index))
          }
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="p-4 space-y-2 bg-gradient-to-br from-gray-25 to-white border-t border-gray-100">
        {fields.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-sm text-gray-500">No configuration needed for this step</p>
          </div>
        ) : (
          fields.map((field: any, index: number) => renderField(field, index))
        )}
      </div>
    </div>
  );
}
