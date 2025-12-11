'use client';

import { Textarea } from '@shared/ui/textarea';
import { Label } from '@shared/ui/label';
import { VariableTextarea } from '@shared/ui/variable-textarea';
import { FieldProps } from './BaseField';

interface TextareaFieldProps extends FieldProps<string> {
  rows?: number;
  supportsVariables?: boolean;
}

export const TextareaField = ({
  label,
  value,
  onChange,
  required = false,
  disabled = false,
  placeholder = '',
  rows = 4,
  supportsVariables
}: TextareaFieldProps) => {
  // List of field labels that should support variable interpolation
  const variableEnabledLabels = [
    'javascript code',
    'ai prompt',
    'assertion',
    'description',
    'template',
    'code'
  ];

  // Check if this field should have variable support
  // If supportsVariables is explicitly defined (true/false), use that value
  // Otherwise, fall back to the label-based heuristic
  const shouldSupportVariables = supportsVariables !== undefined
    ? supportsVariables
    : variableEnabledLabels.some(field => label.toLowerCase().includes(field));

  return (
    <div className="space-y-2">
      <Label padded>
        {label}
        {required && <span className="text-red-500 ml-1">*</span>}
      </Label>
      {shouldSupportVariables ? (
        <VariableTextarea
          value={value || ''}
          onChange={onChange}
          disabled={disabled}
          placeholder={placeholder}
          rows={rows}
          className="resize-y min-h-[100px]"
          enableAutocomplete
          showVariableButton
          enableValidation
        />
      ) : (
        <Textarea
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          disabled={disabled}
          placeholder={placeholder}
          rows={rows}
          className="resize-y min-h-[100px]"
        />
      )}
    </div>
  );
};
