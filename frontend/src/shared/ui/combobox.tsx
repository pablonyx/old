'use client';

import * as React from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Input } from './input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from './dropdown-menu';

export interface ComboboxOption {
  value: string;
  label: string;
  id?: string | number;
}

export interface ComboboxProps {
  value?: string;
  onValueChange: (value: string, option?: ComboboxOption) => void;
  options: ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  allowCreate?: boolean;
  onCreateNew?: (inputValue: string) => void;
  createLabel?: (inputValue: string) => string;
  className?: string;
  disabled?: boolean;
}

export function Combobox({
  value,
  onValueChange,
  options,
  placeholder = 'Select option...',
  searchPlaceholder = 'Search...',
  emptyMessage = 'No options found',
  allowCreate = false,
  onCreateNew,
  createLabel = (inputValue) => `Create "${inputValue}"`,
  className,
  disabled = false,
}: ComboboxProps) {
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
      option.label.toLowerCase().includes(searchValue.toLowerCase())
    );
  }, [options, searchValue]);

  const selectedOption = options.find((option) => option.value === value);
  const exactMatch = options.find(
    (option) => option.value.toLowerCase() === searchValue.toLowerCase()
  );
  const showCreateOption = allowCreate && searchValue && !exactMatch && onCreateNew;

  const handleSelect = (selectedValue: string) => {
    const option = options.find((opt) => opt.value === selectedValue);
    onValueChange(selectedValue, option);
    setOpen(false);
    setSearchValue('');
  };

  const handleCreate = () => {
    if (onCreateNew && searchValue) {
      // Update the value immediately to prevent placeholder flash
      onValueChange(searchValue);
      onCreateNew(searchValue);
      setOpen(false);
      setSearchValue('');
    }
  };

  const handleOpenChange = (newOpen: boolean) => {
    setOpen(newOpen);
    if (!newOpen) {
      setSearchValue('');
    }
  };

  // Handle Enter key press in the search input
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();

      if (filteredOptions.length > 0) {
        // Select the first filtered option
        handleSelect(filteredOptions[0].value);
      } else if (showCreateOption) {
        // Create new option if available
        handleCreate();
      }
    }
  };

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            'w-full justify-between',
            !value && 'text-muted-foreground',
            className
          )}
          disabled={disabled}
        >
          <span className="truncate" title={selectedOption?.label || value || undefined}>
            {selectedOption ? selectedOption.label : value || placeholder}
          </span>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-[--radix-dropdown-menu-trigger-width] w-[520px] min-w-[--radix-dropdown-menu-trigger-width] p-0"
        align="start"
      >
        <div className="p-2">
          <Input
            ref={inputRef}
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            onKeyDown={handleKeyDown}
            className="h-9"
          />
        </div>
        <div className="max-h-48 overflow-y-auto">
          {filteredOptions.length === 0 && !showCreateOption && (
            <div className="px-4 py-3 text-sm text-muted-foreground">
              {emptyMessage}
            </div>
          )}

          {filteredOptions.map((option) => (
            <button
              key={option.value}
              className={cn(
                'relative flex w-full cursor-default select-none items-center rounded-sm px-4 py-2 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground',
                value === option.value && 'bg-accent'
              )}
              onClick={() => handleSelect(option.value)}
            >
              <Check
                className={cn(
                  'mr-2 h-4 w-4 flex-shrink-0',
                  value === option.value ? 'opacity-100' : 'opacity-0'
                )}
              />
              <span className="truncate" title={option.label}>{option.label}</span>
            </button>
          ))}

          {showCreateOption && (
            <>
              {filteredOptions.length > 0 && (
                <div className="border-t border-border mx-2" />
              )}
              <button
                className="relative flex w-full cursor-default select-none items-center rounded-sm px-4 py-2 text-sm outline-none transition-colors hover:bg-blue-50 text-blue-600 font-medium"
                onClick={handleCreate}
              >
                <Plus className="mr-2 h-4 w-4" />
                {createLabel(searchValue)}
              </button>
            </>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
