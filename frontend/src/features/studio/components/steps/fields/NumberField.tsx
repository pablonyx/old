'use client';

import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { FieldProps } from './BaseField';

interface NumberFieldProps extends FieldProps<number> {
  min?: number;
  max?: number;
  step?: number;
}

export const NumberField = ({
  label,
  value,
  onChange,
  required = false,
  disabled = false,
  placeholder = '',
  min,
  max,
  step = 1
}: NumberFieldProps) => {
  return (
    <div className="space-y-2">
      <Label padded>
        {label}
        {required && <span className="text-red-500 ml-1">*</span>}
      </Label>
      <Input
        type="number"
        value={value !== undefined && value !== null ? value : ''}
        onChange={(e) => {
          const val = e.target.value === '' ? undefined : Number(e.target.value);
          onChange(val as number);
        }}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        min={min}
        max={max}
        step={step}
        className="w-full"
      />
    </div>
  );
};
