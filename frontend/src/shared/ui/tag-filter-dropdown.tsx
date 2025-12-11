'use client';

import { useState, useRef, useEffect } from 'react';
import { Filter, ChevronDown, Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tag } from './tag';

export interface TagOption {
  value: string;
  label: string;
}

interface TagFilterDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: TagOption[];
  getCount?: (tag: string) => number;
  placeholder?: string;
  className?: string;
}

export function TagFilterDropdown({
  value,
  onChange,
  options,
  getCount,
  placeholder = 'All Tags',
  className,
}: TagFilterDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  return (
    <div className={cn('relative', className)} ref={dropdownRef}>
      <div
        className={cn(
          'flex h-10 items-center justify-between rounded-md border border-gray-300 bg-white px-3 py-2 text-sm',
          'focus:border-transparent focus:ring-2 focus:ring-blue-500 focus:outline-none',
          'min-w-[180px] cursor-pointer',
          isOpen && 'border-transparent ring-2 ring-blue-500'
        )}
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="flex items-center">
          <Filter className="mr-2 h-4 w-4 text-gray-500" />
          <span className="text-xs text-gray-700">{value ? `Tag: ${value}` : placeholder}</span>
        </div>
        {value && (
          <button
            className="ml-1"
            onClick={e => {
              e.stopPropagation();
              onChange('');
            }}
          >
            <X className="h-4 w-4 text-gray-500 hover:text-gray-700" />
          </button>
        )}
        <ChevronDown
          className={cn(
            'ml-2 h-4 w-4 text-gray-500 transition-transform duration-200',
            isOpen && 'rotate-180 transform'
          )}
        />
      </div>

      {isOpen && (
        <div className="animate-in fade-in-50 data-[side=bottom]:slide-in-from-top-1 absolute z-50 mt-1 min-w-[220px] rounded-md border border-gray-200 bg-white p-1 shadow-lg">
          <div
            className="flex cursor-pointer items-center rounded-sm px-2 py-1.5 text-sm hover:bg-gray-100"
            onClick={() => {
              onChange('');
              setIsOpen(false);
            }}
          >
            <div className="mr-2 w-4">{value === '' && <Check className="h-4 w-4" />}</div>
            <span>All Tags</span>
          </div>

          {options.map(option => (
            <div
              key={option.value}
              className="flex cursor-pointer items-center rounded-sm px-2 py-1.5 text-sm hover:bg-gray-100"
              onClick={() => {
                onChange(option.value);
                setIsOpen(false);
              }}
            >
              <div className="mr-2 w-4">
                {value === option.value && <Check className="h-4 w-4" />}
              </div>
              <div className="flex items-center">
                <Tag
                  text={option.label}
                  color="auto"
                  count={getCount ? getCount(option.value) : undefined}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
