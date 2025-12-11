'use client';

import { useState, Fragment, useRef, useEffect } from 'react';

import Link from 'next/link';
import Image from 'next/image';
import { Menu, Transition } from '@headlessui/react';
import { User, LogOut, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSessionCtx } from '../context';
import { Membership } from '@/features/default/models';

export function UserMenu() {
  const { user, currentOrg, memberships } = useSessionCtx();
  const [isOrgMenuOpen, setIsOrgMenuOpen] = useState(false);
  const orgMenuRef = useRef<HTMLDivElement>(null);

  // Close org menu when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (orgMenuRef.current && !orgMenuRef.current.contains(event.target as Node)) {
        setIsOrgMenuOpen(false);
      }
    }

    if (isOrgMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOrgMenuOpen]);

  // Close org menu when user menu is opened
  const handleUserMenuClick = () => {
    if (isOrgMenuOpen) {
      setIsOrgMenuOpen(false);
    }
  };

  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <div className="h-8 w-8 animate-pulse rounded-full bg-gray-200" />
        <div className="h-5 w-24 animate-pulse rounded bg-gray-200" />
      </div>
    );
  }

  const userInitials =
    user.first_name && user.last_name
      ? `${user.first_name[0]}${user.last_name[0]}`
      : user.email?.substring(0, 2).toUpperCase();

  // const handleOrgSwitch = async () => {
  //   try {
  //     // await switchOrganization(orgId);
  //     setIsOrgMenuOpen(false);
  //   } catch (error) {
  //     console.error('Failed to switch organization', error);
  //   }
  // };

  return (
    <div className="relative z-40 flex items-center">
      {/* Org Switcher */}
      <div className="relative mr-3" ref={orgMenuRef}>
        {/* Organization Dropdown */}
        <Transition
          show={isOrgMenuOpen}
          as={Fragment}
          enter="transition ease-out duration-150"
          enterFrom="transform opacity-0 scale-95"
          enterTo="transform opacity-100 scale-100"
          leave="transition ease-in duration-100"
          leaveFrom="transform opacity-100 scale-100"
          leaveTo="transform opacity-0 scale-95"
        >
          <div className="fixed inset-0 z-30">
            <div
              className="fixed inset-0 bg-black/25"
              onClick={() => setIsOrgMenuOpen(false)}
            ></div>
            <div className="ring-opacity-5 absolute left-0 z-40 mt-2 w-72 origin-top-left rounded-md bg-white py-1 shadow-lg ring-1 ring-black focus:outline-none">
              {/* Current Organization */}
              {currentOrg && (
                <div className="border-b border-gray-100 px-4 py-3">
                  <div className="flex items-center">
                    <div className="mr-3 flex-shrink-0">
                      {currentOrg.logo_url ? (
                        <div className="h-8 w-8 overflow-hidden rounded-md">
                          <Image
                            src={currentOrg.logo_url}
                            alt={currentOrg.name}
                            width={32}
                            height={32}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-100 text-sm text-blue-800">
                          {currentOrg.name.charAt(0)}
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="text-sm font-medium">{currentOrg.name}</div>
                      <div className="mt-0.5 text-xs text-gray-500">Current organization</div>
                    </div>
                  </div>

                  <div className="mt-2 flex gap-1">
                    <Link
                      href="/settings/organization"
                      className="flex-1 rounded border border-gray-200 px-2 py-1 text-center text-xs transition-colors hover:bg-gray-50"
                      onClick={() => setIsOrgMenuOpen(false)}
                    >
                      Settings
                    </Link>
                    <Link
                      href="/settings/organization/members"
                      className="flex-1 rounded border border-gray-200 px-2 py-1 text-center text-xs transition-colors hover:bg-gray-50"
                      onClick={() => setIsOrgMenuOpen(false)}
                    >
                      Members
                    </Link>
                  </div>
                </div>
              )}

              {/* Organization List */}
              <div className="px-4 py-2 text-xs font-medium text-gray-500">Your Organizations</div>

              <div className="max-h-48 overflow-y-auto">
                {memberships && memberships.length > 0 ? (
                  memberships.map((membership: Membership) => (
                    <button
                      key={membership.organization_id}
                      className={cn(
                        'flex w-full items-center px-4 py-2 text-sm transition-colors hover:bg-gray-100',
                        currentOrg?.id === membership.organization_id
                          ? 'bg-gray-50 font-medium'
                          : ''
                      )}
                      // TODO
                      // onClick={() => handleOrgSwitch(membership.organization_id)}
                    >
                      <div className="mr-3 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md bg-blue-100 text-xs text-blue-800">
                        {membership.organization_name.charAt(0)}
                      </div>
                      <div className="flex-1 truncate">
                        <div className="truncate">{membership.organization_name}</div>
                        <div className="text-xs text-gray-500 capitalize">{membership.role}</div>
                      </div>
                      {currentOrg?.id === membership.organization_id && (
                        <div className="bg-magenta-500 ml-2 h-2 w-2 rounded-full" />
                      )}
                    </button>
                  ))
                ) : (
                  <div className="px-4 py-2 text-sm text-gray-500">No organizations found</div>
                )}
              </div>

              {/* Organization Actions */}
              <div className="mt-1 border-t border-gray-200 pt-1">
                <Link
                  href="/settings/organization/new"
                  className="flex w-full items-center px-4 py-2 text-sm text-gray-700 transition-colors hover:bg-gray-100"
                  onClick={() => setIsOrgMenuOpen(false)}
                >
                  <Plus className="mr-3 h-4 w-4 text-gray-500" />
                  Create new organization
                </Link>
              </div>
            </div>
          </div>
        </Transition>
      </div>

      {/* User Menu */}
      <Menu as="div" className="relative">
        {({ open }) => (
          <>
            <div>
              <Menu.Button
                className="flex items-center rounded-full focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:outline-none"
                onClick={handleUserMenuClick}
              >
                <span className="sr-only">Open user menu</span>
                {user.profile_picture_url ? (
                  <div className="h-8 w-8 overflow-hidden rounded-full ring-2 ring-white">
                    <Image
                      className="h-full w-full object-cover"
                      src={
                        user.profile_picture_url ||
                        'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='
                      }
                      alt=""
                      width={32}
                      height={32}
                      onError={e => {
                        // If image fails to load, replace with initials
                        const target = e.target as HTMLImageElement;
                        target.style.display = 'none';
                        target.parentElement?.classList.add('bg-blue-100');
                        target.parentElement?.classList.add('text-blue-800');
                        target.parentElement?.classList.add('flex');
                        target.parentElement?.classList.add('items-center');
                        target.parentElement?.classList.add('justify-center');

                        // Create initials span if it doesn't exist
                        if (!target.nextElementSibling) {
                          const span = document.createElement('span');
                          span.textContent = userInitials;
                          span.className = 'text-sm font-medium';
                          target.parentElement?.appendChild(span);
                        }
                      }}
                    />
                  </div>
                ) : (
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100 text-blue-800 ring-2 ring-white">
                    <span className="text-sm font-medium">{userInitials}</span>
                  </div>
                )}
              </Menu.Button>
            </div>
            <Transition
              as={Fragment}
              show={open}
              enter="transition ease-out duration-150"
              enterFrom="transform opacity-0 scale-95"
              enterTo="transform opacity-100 scale-100"
              leave="transition ease-in duration-100"
              leaveFrom="transform opacity-100 scale-100"
              leaveTo="transform opacity-0 scale-95"
            >
              <Menu.Items className="ring-opacity-5 absolute right-0 z-30 mt-2 w-56 origin-top-right rounded-md border-neutral-100 bg-white py-1 shadow-lg ring-1 ring-black ring-neutral-300 focus:outline-none">
                <div className="border-b border-gray-100 px-4 py-3">
                  <div className="text-sm font-medium">
                    {user.first_name && user.last_name
                      ? `${user.first_name} ${user.last_name}`
                      : user.email?.split('@')[0] || 'User'}
                  </div>
                  <div className="mt-1 truncate text-xs text-gray-500">{user.email}</div>
                </div>
                <Menu.Item>
                  {({ active }: { active: boolean }) => (
                    <Link
                      href="/settings/user"
                      className={cn(
                        active ? 'bg-gray-100' : '',
                        'flex items-center px-4 py-2 text-sm text-gray-700'
                      )}
                    >
                      <User className="mr-3 h-4 w-4 text-gray-500" />
                      Profile
                    </Link>
                  )}
                </Menu.Item>
                <Menu.Item>
                  {({ active }: { active: boolean }) => (
                    <button
                      onClick={async () => {
                        try {
                          // Use the logout API directly for consistency
                          const { logout } = await import('@/features/default');
                          await logout();

                          // Clear client-side storage
                          localStorage.clear();
                          sessionStorage.clear();

                          // Clear cookies
                          document.cookie.split(";").forEach((c) => {
                            document.cookie = c.replace(/^ +/, "").replace(/=.*/, "=;expires=" + new Date().toUTCString() + ";path=/");
                          });

                          // Hard navigation to login
                          window.location.href = '/login';
                        } catch (error) {
                          console.error('Logout error:', error);
                          window.location.href = '/login';
                        }
                      }}
                      className={cn(
                        active ? 'bg-gray-100' : '',
                        'flex items-center w-full text-left px-4 py-2 text-sm text-gray-700'
                      )}
                    >
                      <LogOut className="mr-3 h-4 w-4 text-gray-500" />
                      Log out
                    </button>
                  )}
                </Menu.Item>
              </Menu.Items>
            </Transition>
          </>
        )}
      </Menu>
    </div>
  );
}
