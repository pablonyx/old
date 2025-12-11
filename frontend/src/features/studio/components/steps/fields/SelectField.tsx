'use client';

import { Label } from '@shared/ui/label';   // or whatever label component you use
import { cn }   from '@/lib/utils';         // tailwind class-name helper, optional

interface SelectFieldProps {
  label: string;
  value: string;
  options: string[];
  required?: boolean;
  onChange: (v: string) => void;
}

/**
 * Convert an enum literal coming from the spec
 * (e.g. "TEXT", "REGEX_MATCH") → "Text", "Regex match".
 * Keeps the underlying <option value> intact.
 */
function humaniseEnum(value: string) {
  return value
    .split('_')                     // "REGEX_MATCH" → ["REGEX", "MATCH"]
    .map(
      part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()
    )                               // ["Regex", "Match"]
    .join(' ');                     // "Regex Match"
}

export function SelectField({
  label,
  value,
  options,
  required,
  onChange,
}: SelectFieldProps) {
  return (
    <div className="space-y-1">
      <Label padded className="block text-sm font-medium">
        {label}{required ? ' *' : ''}
      </Label>


      <select
        className={cn(
          'block w-full rounded-md border border-gray-300',
          'p-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-600'
        )}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
      >
        {/* empty option lets user clear the field if not required */}
        {!required && <option value="" />}
        {options.map(opt => (
          <option key={opt} value={opt}>
            {humaniseEnum(opt)}
          </option>
        ))}
      </select>
    </div>
  );
}
