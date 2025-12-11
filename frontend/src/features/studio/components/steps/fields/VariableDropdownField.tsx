import React from 'react';
import { Label } from '@/shared/ui/label';
import { VariableSearchDropdown } from '@/features/test-suites/components/VariableSearchDropdown';

interface VariableDropdownFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
  suiteId?: string;
}

export const VariableDropdownField: React.FC<VariableDropdownFieldProps> = ({
  label,
  value,
  onChange,
  required,
  placeholder,
  defaultValue,
  suiteId,
}) => {
  return (
    <div className="space-y-2">
      <Label className="text-sm font-medium">
        {label}
        {required && <span className="text-destructive ml-1">*</span>}
      </Label>
      <VariableSearchDropdown
        value={value}
        onChange={onChange}
        suiteId={suiteId}
        placeholder={placeholder}
        defaultValue={defaultValue}
      />
    </div>
  );
};
