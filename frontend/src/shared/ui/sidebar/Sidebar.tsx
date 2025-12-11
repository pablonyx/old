import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { NAV_SECTIONS, HELP_ITEMS } from './nav-items';
import { DropdownNavItem } from './DropdownNavItem';
import { OrganizationPicker } from './OrganizationPicker';

export function Sidebar() {
  const pathname = usePathname();

  const isItemActive = (item: { href: string; key?: string }) =>
    pathname === item.href || pathname?.startsWith(`${item.href}/`);

  return (
    <div className="flex h-full w-full flex-col bg-neutral-50 text-zinc-800">
      {/* logo */}
      <div className="flex h-14 items-center pl-5 pr-6">
        <Link href="/" className="text-xl font-semibold">
          Keystone
        </Link>
      </div>

      {/* organization picker */}
      <OrganizationPicker />

      {/* nav + help */}
      <div className="flex h-full flex-col justify-between overflow-y-auto p-3">
        <div>
          {NAV_SECTIONS.map((section, i) => (
            <div
              key={section.id}
              className={cn(
                'mb-2 text-xs  flex flex-col gap-px pb-2',
                i < NAV_SECTIONS.length - 1 && 'border-b border-neutral-200',
              )}
            >
              {section.items.map(item =>
                item.hasDropdown ? (
                  <DropdownNavItem key={item.key} item={item} isItemActive={isItemActive} />
                ) : (
                  <Link
                    key={item.key}
                    href={item.href}
                    className={cn(
                      'flex items-center rounded-lg p-2 text-xs font-medium',
                      isItemActive(item)
                        ? item.highlight
                          ? 'bg-slate-200 text-blue-900'
                          : 'bg-neutral-100 text-neutral-900'
                        : 'text-neutral-500 hover:bg-neutral-200/50',
                    )}
                  >
                    <span
                      className={cn(
                        'relative',
                        isItemActive(item) ? 'text-blue-600' : 'text-neutral-500',
                      )}
                    >
                      {item.icon}
                    </span>
                    <span className="ml-2">{item.label}</span>
                  </Link>
                ),
              )}
            </div>
          ))}
        </div>

        {/* help links */}
        <div className="text-sm font-medium text-neutral-600">
          {HELP_ITEMS.map(item => (
            <Link
              key={item.key}
              href={item.href}
              className="flex items-center rounded-lg p-2 hover:bg-neutral-50"
            >
              <span className="mr-2 text-neutral-500">{item.icon}</span>
              {item.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
