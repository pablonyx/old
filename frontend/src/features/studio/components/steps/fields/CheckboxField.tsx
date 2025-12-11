'use client';

import { Checkbox } from '@shared/ui/checkbox';
import { Label } from '@shared/ui/label';
import { FieldProps } from './BaseField';

export const CheckboxField = ({
  label,
  value,
  onChange,
  disabled = false,
}: FieldProps<boolean>) => {
  return (
    <div className="flex items-center space-x-2 pt-1">
      <Checkbox
        id={`checkbox-${label.toLowerCase().replace(/\s+/g, '-')}`}
        checked={value || false}
        onCheckedChange={(checked) => onChange(checked as boolean)}
        disabled={disabled}
      />
      <Label
        htmlFor={`checkbox-${label.toLowerCase().replace(/\s+/g, '-')}`}
        className="text-sm font-normal"
      >
        {label}
      </Label>
    </div>
  );
};
