'use client';

import { FieldProps } from './BaseField';
import FilePicker from '@/features/files/components/FilePicker';
import type { FileRead } from '@/generated';

interface FileLibraryFieldProps extends FieldProps<string[]> {
  availableFiles?: FileRead[];
}

export function FileLibraryField({
  label,
  value,
  onChange,
  placeholder,
  availableFiles
}: FileLibraryFieldProps) {
  const fileIds = Array.isArray(value) ? value : [];

  return (
    <FilePicker
      label={label}
      value={fileIds}
      onChange={onChange}
      multiple={true}
      placeholder={placeholder || "Select files to upload..."}
      availableFiles={availableFiles}
    />
  );
}
