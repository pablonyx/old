import { Filter } from 'lucide-react';
import { cn } from '@/lib/utils';

interface FilterOption {
  value: string;
  label: string;
}

interface FilterDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: FilterOption[];
  placeholder?: string;
  className?: string;
}

export function FilterDropdown({
  value,
  onChange,
  options,
  placeholder = 'Filter...',
  className,
}: FilterDropdownProps) {
  return (
    <div className={cn('relative', className)}>
      <select
        className="appearance-none rounded-md border border-gray-300 bg-white px-8 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-blue-500 focus:outline-none"
        value={value}
        onChange={e => onChange(e.target.value)}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Filter className="pointer-events-none absolute top-2 right-3 text-gray-400" size={16} />
    </div>
  );
}
