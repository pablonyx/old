'use client';

export interface FieldProps<T> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
}
