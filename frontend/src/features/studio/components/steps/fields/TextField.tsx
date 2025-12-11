'use client';

import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { VariableInput } from '@shared/ui/variable-input';
import { FieldProps } from './BaseField';

interface TextFieldProps extends FieldProps<string> {
  supportsVariables?: boolean;
}

export const TextField = ({
  label,
  value,
  onChange,
  required = false,
  disabled = false,
  placeholder = '',
  supportsVariables
}: TextFieldProps) => {
  // List of field names that should support variable interpolation
  const variableEnabledFields = [
    'value', // TYPE step - text to type
    'url', // NAVIGATE step
    'text', // Various steps
    'expectedValue', // Assertion steps
    'javascriptCode', // JS_ASSERT
    'code', // JS execution
    'aiPrompt', // AI steps
    'assertion', // AI_ASSERTION
    'template', // COPY_TO_CLIPBOARD
    'optionValue', // SELECT
    'optionText', // SELECT
    'fallbackValue', // STORE
    'searchValue', // PAGE_CHECK
    'fromVariable', // COPY_TO_CLIPBOARD
  ];

  // Check if this field should have variable support
  // If supportsVariables is explicitly defined (true/false), use that value
  // Otherwise, fall back to the label-based heuristic
  const shouldSupportVariables = supportsVariables !== undefined
    ? supportsVariables
    : (
      variableEnabledFields.some(field => label.toLowerCase().includes(field.toLowerCase())) ||
      label.toLowerCase().includes('value') ||
      label.toLowerCase().includes('text') ||
      label.toLowerCase().includes('url') ||
      label.toLowerCase().includes('prompt')
    );

  return (
    <div className="space-y-2">
      <Label padded>
        {label}
        {required && <span className="text-red-500 ml-1">*</span>}
      </Label>
      {shouldSupportVariables ? (
        <VariableInput
          value={value || ''}
          onChange={onChange}
          disabled={disabled}
          placeholder={placeholder}
          enableAutocomplete
          showVariableButton
          enableValidation
          showPreview={false} // Don't show preview in step editor
        />
      ) : (
        <Input
          type="text"
          value={value || ''}
          onChange={(e) => {
            onChange(e.target.value);
          }}
          required={required}
          disabled={disabled}
          placeholder={placeholder}
          className="w-full"
        />
      )}
    </div>
  );
};
