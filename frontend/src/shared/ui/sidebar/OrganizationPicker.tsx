import React, { useState, useEffect, useRef } from 'react';
import { Check, ChevronDown, Cog, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSessionCtx } from '@/shared/context';
import { ManageOrganizationModal } from './ManageOrganizationModal';
import { CreateOrganizationModal } from './CreateOrganizationModal';
import { switchOrganization } from '@/features/users/api';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';


export function OrganizationPicker() {
  const { currentOrg, memberships, refreshSession } = useSessionCtx();
  const [orgOpen, setOrgOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const orgRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const queryClient = useQueryClient();

  const handleSwitchOrganization = async (orgId: string) => {
    await switchOrganization(orgId);
    await refreshSession();

    // Clear all cached data when switching organizations
    queryClient.clear();

    await router.push('/suites');
    setOrgOpen(false);
  };

  /* outside click – close org dropdown */
  useEffect(() => {
    function closeOnClick(e: MouseEvent) {
      if (orgRef.current && !orgRef.current.contains(e.target as Node)) setOrgOpen(false);
    }
    if (orgOpen) document.addEventListener('mousedown', closeOnClick);
    return () => document.removeEventListener('mousedown', closeOnClick);
  }, [orgOpen]);

  return (
    <>
      <div className="px-3 py-2" ref={orgRef}>
        <div
          className="flex w-full cursor-pointer items-center justify-between rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2.5"
          onClick={() => setOrgOpen(o => !o)}
        >
          <span className="flex-grow truncate text-xs font-medium">
            {currentOrg?.name || 'Organization'}
          </span>
          <ChevronDown className="ml-2 h-4 w-4 text-neutral-500" />
        </div>

        {/* org dropdown */}
        {orgOpen && (
          <div className="absolute left-3 right-3 z-40 mt-1.5 max-h-[calc(100vh-120px)] max-w-[240px] overflow-auto rounded-lg bg-white shadow-lg border border-neutral-300">
            {/* memberships list */}
            <span className="block px-4 py-2 text-xs font-medium uppercase tracking-wider text-zinc-500">
              Organizations
            </span>
            <div className="flex max-h-[200px] flex-col overflow-y-auto">
              {memberships?.length ? (
                memberships.map(m => (
                  <button
                    key={m.organization_id}
                    onClick={() => handleSwitchOrganization(m.organization_id.toString())}
                    className={cn(
                      'relative flex h-12 items-center gap-3 px-4 py-2 text-left text-sm',
                      m.organization_id === currentOrg?.id ? 'bg-neutral-100' : 'hover:bg-neutral-50',
                    )}
                  >
                    {/* Organization Logo */}
                    {m.organization_logo_url ? (
                      <img
                        src={m.organization_logo_url}
                        alt={m.organization_name}
                        className="h-8 w-8 rounded-md object-cover flex-shrink-0"
                      />
                    ) : (
                      <div className="h-8 w-8 rounded-md bg-neutral-200 flex items-center justify-center flex-shrink-0">
                        <span className="text-xs font-medium text-neutral-600">
                          {m.organization_name.charAt(0).toUpperCase()}
                        </span>
                      </div>
                    )}
                    <div className="flex-grow min-w-0">
                      <p className="font-medium truncate">{m.organization_name}</p>
                      <p className="text-xs text-neutral-500">{m.role}</p>
                    </div>
                    {m.organization_id === currentOrg?.id && (
                      <Check className="h-4 w-4 text-blue-600 flex-shrink-0" />
                    )}
                  </button>
                ))
              ) : (
                <p className="px-4 py-3 text-center text-sm text-neutral-500">No organizations</p>
              )}
            </div>

            <div className="border-t border-neutral-200">
              <button
                className="flex h-10 w-full items-center gap-2 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                onClick={() => {
                  setCreateOpen(true);
                  setOrgOpen(false);
                }}
              >
                <Plus className="h-4 w-4 text-neutral-500" />
                Create Organization
              </button>

              <button
                className="flex h-10 w-full items-center gap-2 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                onClick={() => {
                  setManageOpen(true);
                  setOrgOpen(false);
                }}
              >
                <Cog className="h-4 w-4 text-neutral-500" />
                Manage Organization
              </button>
            </div>
          </div>
        )}
      </div>

      {/* modal mount */}
      <ManageOrganizationModal open={manageOpen} onOpenChange={setManageOpen} />
      <CreateOrganizationModal open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}
