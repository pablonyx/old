import React, { useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { NavItem } from './nav-items';

interface DropdownNavItemProps {
  item: NavItem;
  isItemActive: (navItem: { key: string; href: string }) => boolean;
}

export function DropdownNavItem({ item, isItemActive }: DropdownNavItemProps) {
  const [open, setOpen] = useState(false);

  if (!item.hasDropdown || !item.dropdownItems) return null; // safety

  return (
    <div className="relative">
      {/* top-level link acts as label */}
      <Link
        href={item.href}
        className={cn(
          'flex items-center rounded-lg p-2 font-medium',
          isItemActive(item)
            ? item.highlight
              ? 'bg-slate-200 text-blue-900'
              : 'bg-neutral-100 text-neutral-900'
            : 'text-neutral-500 hover:bg-neutral-200/50',
        )}
        onClick={e => {
          e.preventDefault(); // toggle only
          setOpen(prev => !prev);
        }}
      >
        <span className={cn('relative', isItemActive(item) ? 'text-blue-600' : 'text-neutral-500')}>
          {item.icon}
        </span>
        <span className="ml-2 flex-grow">{item.label}</span>
        <ChevronDown
          size={16}
          className={cn('text-neutral-500 transition-transform', open && 'rotate-180')}
        />
      </Link>

      {/* dropdown links */}
      {open && (
        <div className="mt-1 ml-7 space-y-1">
          {item.dropdownItems.map(sub => (
            <Link
              key={sub.key}
              href={sub.href}
              className={cn(
                'flex items-center rounded-md px-2 py-1.5 text-sm',
                isItemActive(sub)
                  ? 'bg-blue-100 font-medium text-blue-800'
                  : 'text-neutral-600 hover:bg-neutral-200/50',
              )}
            >
              {sub.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
