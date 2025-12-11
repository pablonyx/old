import React, { Fragment, useState } from 'react';
import { Menu } from '@headlessui/react';
import { MoreHorizontal, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ConfirmationModal } from '@shared/ui';
import { RoleType, getRoleIcon } from '@shared/ui/role-selector';
import { useUpdateMemberRole, useRemoveMember, useTransferOwnership } from '@/features/organizations/hooks';

interface MemberActionsProps {
  member: any;
  myRole: RoleType | null;
  updateRole: ReturnType<typeof useUpdateMemberRole>;
  transferOwnership: ReturnType<typeof useTransferOwnership>;
  removeMember: ReturnType<typeof useRemoveMember>;
  refetchMembers: () => Promise<any>;
}

export function MemberActions({
  member,
  myRole,
  updateRole,
  transferOwnership,
  removeMember,
  refetchMembers,
}: MemberActionsProps) {
  const role = member.role as RoleType;
  const [confirmRemove, setConfirmRemove] = useState(false);

  const canPromoteToAdmin = myRole === 'owner' && role === 'member';
  const canDemoteToMember = myRole === 'owner' && role === 'admin';
  const canTransferOwnership = myRole === 'owner' && role !== 'owner';
  const canRemove =
    myRole === 'owner' || (myRole === 'admin' && role === 'member');

  const changeRole = async (r: RoleType) => {
    await updateRole.mutateAsync({ userId: member.user_id, role: r as "member" | "admin" });
    refetchMembers();
  };

  const transfer = async () => {
    await transferOwnership.mutateAsync(member.user_id);
    refetchMembers();
  };

  const remove = async () => {
    await removeMember.mutateAsync(member.user_id);
    setConfirmRemove(false);
    refetchMembers();
  };

  return (
    <Fragment>
      <Menu as="div" className="relative inline-block text-left">
        <Menu.Button className="text-neutral-400 hover:text-neutral-600">
          <MoreHorizontal size={16} />
        </Menu.Button>
        <Menu.Items className="absolute right-0 z-10 mt-1 w-48 origin-top-right divide-y divide-neutral-100 rounded-md bg-white py-1 shadow-lg ring-1 ring-black ring-opacity-5 focus:outline-none">
          {canPromoteToAdmin && (
            <Menu.Item>
              {({ active }) => (
                <button
                  className={cn(
                    'flex w-full items-center px-4 py-2 text-sm',
                    active && 'bg-neutral-100',
                  )}
                  onClick={() => changeRole('admin')}
                >
                  {getRoleIcon('admin', 12)} Promote to Admin
                </button>
              )}
            </Menu.Item>
          )}
          {canDemoteToMember && (
            <Menu.Item>
              {({ active }) => (
                <button
                  className={cn(
                    'flex w-full items-center px-4 py-2 text-sm',
                    active && 'bg-neutral-100',
                  )}
                  onClick={() => changeRole('member')}
                >
                  {getRoleIcon('member', 12)} Demote to Member
                </button>
              )}
            </Menu.Item>
          )}
          {canTransferOwnership && (
            <Menu.Item>
              {({ active }) => (
                <button
                  className={cn(
                    'flex w-full items-center px-4 py-2 text-sm',
                    active && 'bg-neutral-100',
                  )}
                  onClick={transfer}
                >
                  {getRoleIcon('owner', 12)} Transfer Ownership
                </button>
              )}
            </Menu.Item>
          )}
          {canRemove && (
            <Menu.Item>
              {({ active }) => (
                <button
                  className={cn(
                    'flex w-full items-center px-4 py-2 text-sm text-red-600',
                    active && 'bg-neutral-100',
                  )}
                  onClick={() => setConfirmRemove(true)}
                >
                  <Trash2 size={12} className="mr-2" />
                  Remove
                </button>
              )}
            </Menu.Item>
          )}
        </Menu.Items>
      </Menu>

      {/* confirm removal */}
      {confirmRemove && (
        <ConfirmationModal
          entityType="member"
          entityName={member.user?.email}
          variant="destructive"
          actionButtonText="Remove"
          onClose={() => setConfirmRemove(false)}
          onSubmit={remove}
        />
      )}
    </Fragment>
  );
}
