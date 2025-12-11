import { useState, useMemo } from 'react';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Option {
  value: string;
  label: string;
  description?: string;
}

interface CheckboxListProps {
  options: Option[];
  selectedValues: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  maxHeight?: string;
  emptyMessage?: string;
}

export function CheckboxList({
  options,
  selectedValues,
  onChange,
  placeholder = "Search...",
  maxHeight = "200px",
  emptyMessage = "No items found"
}: CheckboxListProps) {
  const [search, setSearch] = useState('');

  const filteredOptions = useMemo(() => {
    if (!search) return options;
    const searchLower = search.toLowerCase();
    return options.filter(opt =>
      opt.label.toLowerCase().includes(searchLower) ||
      opt.description?.toLowerCase().includes(searchLower)
    );
  }, [options, search]);

  const handleToggle = (value: string) => {
    const newValues = selectedValues.includes(value)
      ? selectedValues.filter(v => v !== value)
      : [...selectedValues, value];
    onChange(newValues);
  };

  return (
    <div className="border border-gray-200 rounded-md">
      <div className="p-2 border-b border-gray-200">
        <div className="relative">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={placeholder}
            className="pl-8 h-8 border-0 focus:ring-0"
          />
        </div>
      </div>

      <div
        className="p-2 space-y-1 overflow-auto"
        style={{ maxHeight }}
      >
        {filteredOptions.length === 0 ? (
          <div className="text-sm text-gray-500 text-center py-4">
            {emptyMessage}
          </div>
        ) : (
          filteredOptions.map((option) => (
            <label
              key={option.value}
              className={cn(
                "flex items-start space-x-2 p-2 rounded cursor-pointer",
                "hover:bg-gray-50 transition-colors"
              )}
            >
              <Checkbox
                checked={selectedValues.includes(option.value)}
                onCheckedChange={() => handleToggle(option.value)}
                className="mt-0.5"
              />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-gray-900">
                  {option.label}
                </div>
                {option.description && (
                  <div className="text-xs text-gray-500 truncate">
                    {option.description}
                  </div>
                )}
              </div>
            </label>
          ))
        )}
      </div>
    </div>
  );
}
