'use client';

import * as React from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Badge } from './badge';
import { Input } from './input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from './dropdown-menu';

export interface MultiSelectOption {
  value: string;
  label: string;
  id?: string | number;
  description?: string;
}

export interface MultiSelectProps {
  values: string[];
  onValuesChange: (values: string[]) => void;
  options: MultiSelectOption[];
  placeholder?: string;
  emptyMessage?: string;
  className?: string;
  disabled?: boolean;
  maxSelectedDisplay?: number;
}

export function MultiSelect({
  values,
  onValuesChange,
  options,
  placeholder = 'Select options...',
  emptyMessage = 'No options available',
  className,
  disabled = false,
  maxSelectedDisplay = 3,
}: MultiSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [searchValue, setSearchValue] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);

  // Auto-focus the search input when dropdown opens
  React.useEffect(() => {
    if (open) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    }
  }, [open]);

  const filteredOptions = React.useMemo(() => {
    if (!searchValue) return options;
    return options.filter((option) =>
      option.label.toLowerCase().includes(searchValue.toLowerCase()) ||
      option.description?.toLowerCase().includes(searchValue.toLowerCase())
    );
  }, [options, searchValue]);

  const selectedOptions = filteredOptions.filter((option) => values.includes(option.value));
  const availableOptions = filteredOptions.filter((option) => !values.includes(option.value));

  const handleSelect = (value: string) => {
    if (values.includes(value)) {
      onValuesChange(values.filter((v) => v !== value));
    } else {
      onValuesChange([...values, value]);
    }
  };

  const handleRemove = (value: string) => {
    onValuesChange(values.filter((v) => v !== value));
  };

  const handleOpenChange = (newOpen: boolean) => {
    setOpen(newOpen);
    if (!newOpen) {
      setSearchValue('');
    }
  };

  const displayText = React.useMemo(() => {
    const allSelectedOptions = options.filter((option) => values.includes(option.value));
    if (allSelectedOptions.length === 0) {
      return placeholder;
    }
    if (allSelectedOptions.length <= maxSelectedDisplay) {
      return allSelectedOptions.map((option) => option.label).join(', ');
    }
    return `${allSelectedOptions.slice(0, maxSelectedDisplay).map((option) => option.label).join(', ')} +${allSelectedOptions.length - maxSelectedDisplay} more`;
  }, [options, values, maxSelectedDisplay, placeholder]);

  return (
    <div className="space-y-2 max-w-full">
      <DropdownMenu open={open} onOpenChange={handleOpenChange}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className={cn(
              'w-full justify-between min-h-10 h-auto',
              values.length === 0 && 'text-muted-foreground',
              className
            )}
            disabled={disabled}
          >
            <span className="truncate text-left">{displayText}</span>
            <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-[--radix-dropdown-menu-trigger-width] max-w-md min-w-[--radix-dropdown-menu-trigger-width] p-0" align="start">
          <div className="p-2">
            <Input
              ref={inputRef}
              placeholder="Search..."
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              className="h-9"
            />
          </div>
          <div className="max-h-48 overflow-y-auto">
            {filteredOptions.length === 0 && (
              <div className="px-4 py-3 text-sm text-muted-foreground">
                {searchValue ? 'No matching options found' : emptyMessage}
              </div>
            )}

            {selectedOptions.length > 0 && (
              <>
                <div className="px-4 py-2 text-xs font-semibold text-muted-foreground border-b">
                  Selected ({values.filter(v => options.some(opt => opt.value === v)).length})
                </div>
                {selectedOptions.map((option) => (
                  <button
                    key={option.value}
                    className="relative flex w-full cursor-default select-none items-center rounded-sm px-4 py-2 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground bg-accent/50"
                    onClick={() => handleSelect(option.value)}
                  >
                    <Check className="mr-2 h-4 w-4" />
                    <div className="flex-1 text-left">
                      <div className="font-medium">{option.label}</div>
                      {option.description && (
                        <div className="text-xs text-muted-foreground">{option.description}</div>
                      )}
                    </div>
                  </button>
                ))}
              </>
            )}

            {availableOptions.length > 0 && (
              <>
                {selectedOptions.length > 0 && (
                  <div className="px-4 py-2 text-xs font-semibold text-muted-foreground border-t border-b">
                    Available ({availableOptions.length})
                  </div>
                )}
                {availableOptions.map((option) => (
                  <button
                    key={option.value}
                    className="relative flex w-full cursor-default select-none items-center rounded-sm px-4 py-2 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground"
                    onClick={() => handleSelect(option.value)}
                  >
                    <div className="mr-2 h-4 w-4" />
                    <div className="flex-1 text-left">
                      <div className="font-medium">{option.label}</div>
                      {option.description && (
                        <div className="text-xs text-muted-foreground">{option.description}</div>
                      )}
                    </div>
                  </button>
                ))}
              </>
            )}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Selected items as badges */}
      {values.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {options.filter(option => values.includes(option.value)).map((option) => (
            <Badge key={option.value} variant="secondary" className="flex items-center gap-1">
              {option.label}
              <button
                type="button"
                onClick={() => handleRemove(option.value)}
                className="hover:bg-gray-300 rounded-full p-0.5 ml-1"
                disabled={disabled}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}
