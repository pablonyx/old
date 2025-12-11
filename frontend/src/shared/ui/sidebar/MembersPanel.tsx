import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { Mail, User, UserPlus, Trash2, MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { useSessionCtx } from '@/shared/context';
import {
  useOrganizationMembers,
  useUpdateMemberRole,
  useRemoveMember,
  useTransferOwnership,
} from '@/features/organizations/hooks';
import { useCancelInvite, useCreateInvite, useOrganizationInvites } from '@/features/invites';
import { Button } from '@shared/ui';
import { FormField } from '@shared/ui/form-field';
import { RoleSelector, getRoleBadgeClasses, getRoleIcon, type RoleType } from '@shared/ui/role-selector';
import { ConfirmationModal } from '@shared/ui';
import { cn } from '@/lib/utils';
import { Menu } from '@headlessui/react';

export function MembersPanel() {
  const { currentOrg, user } = useSessionCtx();
  const orgId = currentOrg?.id;
  const {
    data: members = [],
    isLoading: loadingMembers,
    refetch: refetchMembers,
  } = useOrganizationMembers(orgId ?? 0, !!orgId);
  const {
    data: invites = [],
    isLoading: loadingInvites,
    refetch: refetchInvites,
  } = useOrganizationInvites(orgId ?? 0);

  const createInvite = useCreateInvite(orgId ?? 0);
  const cancelInvite = useCancelInvite(orgId ?? 0);
  const updateRole = useUpdateMemberRole(orgId ?? 0);
  const removeMember = useRemoveMember(orgId ?? 0);
  const transferOwnership = useTransferOwnership(orgId ?? 0);

  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<RoleType>('member');
  const [pending, setPending] = useState(false);
  const [currentUserRole, setCurrentUserRole] = useState<RoleType | null>(null);
  const [inviteError, setInviteError] = useState('');

  // Confirmation modals
  const [showCancelInviteConfirm, setShowCancelInviteConfirm] = useState(false);
  const [inviteToCancel, setInviteToCancel] = useState<number | null>(null);
  const [showTransferConfirm, setShowTransferConfirm] = useState(false);
  const [transferToMemberId, setTransferToMemberId] = useState<number | null>(null);
  const [transferToEmail, setTransferToEmail] = useState('');

  /* figure out my role */
  useEffect(() => {
    if (user && members.length) {
      const me = members.find(m => m.id === user.id);
      setCurrentUserRole(me?.role as RoleType);
    }
  }, [members, user]);

  const sendInvite = async () => {
    if (!orgId) return;
    try {
      setPending(true);
      setInviteError('');
      await createInvite.mutateAsync({ email: inviteEmail, role: inviteRole });
      setInviteEmail('');
      setInviteRole('member');
      setShowInvite(false);
      refetchInvites();
      toast.success('Invitation sent successfully');
    } catch (err: any) {
      setInviteError(err.message || 'Failed to send invitation');
      toast.error('Invite failed');
    } finally {
      setPending(false);
    }
  };

  const handleCancelInvite = (inviteId: number) => {
    setInviteToCancel(inviteId);
    setShowCancelInviteConfirm(true);
  };

  const confirmCancelInvite = async () => {
    if (!inviteToCancel) return;
    try {
      await cancelInvite.mutateAsync(inviteToCancel);
      setShowCancelInviteConfirm(false);
      setInviteToCancel(null);
      refetchInvites();
      toast.success('Invitation cancelled');
    } catch {
      toast.error('Failed to cancel invitation');
    }
  };

  const handleUpdateRole = async (userId: number, role: 'admin' | 'member') => {
    if (!orgId) return;
    try {
      await updateRole.mutateAsync({ userId, role });
      refetchMembers();
      toast.success(`Role updated to ${role}`);
    } catch {
      toast.error('Failed to update role');
    }
  };

  const handleTransferOwnership = (userId: number, email: string) => {
    setTransferToMemberId(userId);
    setTransferToEmail(email);
    setShowTransferConfirm(true);
  };

  const confirmTransferOwnership = async () => {
    if (!transferToMemberId) return;
    try {
      await transferOwnership.mutateAsync(transferToMemberId);
      setShowTransferConfirm(false);
      setTransferToMemberId(null);
      setTransferToEmail('');
      refetchMembers();
      toast.success('Organization ownership transferred successfully');
    } catch {
      toast.error('Failed to transfer ownership');
    }
  };

  /* helpers -------------------------------------------------------------- */
  const roleCanManage = true;
  // currentUserRole === 'owner' || currentUserRole === 'admin';

  /* UI ------------------------------------------------------------------- */
  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 space-y-8 overflow-y-auto">
        {/* invite section - now inline instead of in a modal */}
        {roleCanManage && (
          <div className="rounded-lg border border-neutral-200 bg-white overflow-hidden">
            <header className="bg-neutral-50 px-6 py-3 text-sm font-medium tracking-wide text-neutral-600 flex justify-between items-center">
              <span>Add New Member</span>
              {!showInvite ? (
                <Button
                  className="flex items-center gap-1 text-xs"
                  onClick={() => setShowInvite(true)}
                >
                  <UserPlus size={12} /> Invite Member
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  className="text-xs"
                  onClick={() => setShowInvite(false)}
                >
                  Cancel
                </Button>
              )}
            </header>

            {showInvite && (
              <div className="p-4 space-y-4">
                {inviteError && (
                  <div className="bg-destructive/10 text-destructive border-destructive/20 rounded-md border p-3 text-sm">
                    {inviteError}
                  </div>
                )}

                <FormField label="Email" required>
                  <div className="relative">
                    <Mail size={16} className="absolute left-2.5 top-2.5 text-neutral-400" />
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={e => setInviteEmail(e.target.value)}
                      className="w-full rounded-md border border-neutral-200 py-2 pl-9 pr-3 text-sm shadow-sm"
                      placeholder="colleague@company.com"
                      required
                    />
                  </div>
                </FormField>

                <FormField label="Role">
                  <RoleSelector
                    value={inviteRole}
                    onChange={setInviteRole}
                    showOwnerOption={currentUserRole === 'owner'}
                  />
                  <p className="mt-1 text-xs text-neutral-500">
                    <strong>Members</strong> can view and run tests. <strong>Admins</strong> can
                    manage tests and invite team members. <strong>Owners</strong> have full
                    control over the organization.
                  </p>
                </FormField>

                <div className="flex justify-end">
                  <Button onClick={sendInvite} disabled={pending || createInvite.isPending}>
                    {pending ? 'Sending…' : 'Send Invite'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* members table */}
        <section className="rounded-lg border border-neutral-200 bg-white">
          <header className="bg-neutral-50 px-6 py-3 text-sm font-medium tracking-wide text-neutral-600">
            Team Members ({loadingMembers ? '...' : members.length})
          </header>
          <div className="overflow-visible">
            <table className="min-w-full divide-y divide-neutral-200">
              <tbody>
                {loadingMembers ? (
                  <tr>
                    <td className="px-6 py-4 text-center text-neutral-400">Loading…</td>
                  </tr>
                ) : members.length === 0 ? (
                  <tr>
                    <td className="px-6 py-4 text-center text-neutral-400">No members</td>
                  </tr>
                ) : (
                  members.map(member => {
                    const role = member.role as RoleType;
                    return (
                      <tr key={member.id} className="divide-x divide-neutral-200">
                        <td className="flex items-center gap-3 px-6 py-3">
                          <div className="h-8 w-8 flex items-center justify-center flex-shrink-0 overflow-hidden rounded-full bg-neutral-100">
                            {member.profile_picture_url ? (
                              <Image
                                src={member.profile_picture_url}
                                alt=""
                                width={32}
                                height={32}
                                className="h-5 w-5 object-cover"
                              />
                            ) : (
                              <User className="h-5 w-5 text-neutral-400" />
                            )}
                          </div>
                          <div>
                            <div className="text-sm font-medium text-neutral-900">
                              {member.first_name
                                ? `${member.first_name} ${member.last_name}`
                                : member.email}
                            </div>
                            <div className="text-xs text-neutral-500">{member.email}</div>
                          </div>
                        </td>
                        <td className="px-4">
                          <span className={getRoleBadgeClasses(role)}>
                            {getRoleIcon(role, 12)}
                            <span className="ml-1 capitalize">{role}</span>
                          </span>
                        </td>
                        {roleCanManage && member.id !== user?.id && (
                          <td className="px-4 text-right">
                            <Menu as="div" className="relative overflow-visible inline-block text-left">
                              <Menu.Button className="text-neutral-500 hover:text-neutral-700 rounded p-1 hover:bg-neutral-100">
                                <MoreHorizontal size={16} />
                              </Menu.Button>
                              <Menu.Items className="absolute right-0 bottom-full z-100 mb-1 w-48 origin-bottom-right divide-y divide-neutral-200 rounded-md bg-neutral-50 py-1 shadow-md ring-1 ring-neutral-200 focus:outline-none">
                                {/* Role change options */}
                                {/* TODO */}
                                {true && (
                                  <>
                                    <Menu.Item>
                                      {({ active }) => (
                                        <button
                                          className={cn(
                                            'flex w-full items-center px-4 py-2 text-sm',
                                            active && 'bg-neutral-200/50',
                                          )}
                                              onClick={() => handleUpdateRole(member.id, 'member')}
                                          disabled={role === 'member' || updateRole.isPending}
                                        >
                                          <span className="mr-2">{getRoleIcon('member', 12)}</span>
                                          Change to Member
                                        </button>
                                      )}
                                    </Menu.Item>
                                    <Menu.Item>
                                      {({ active }) => (
                                        <button
                                          className={cn(
                                            'flex w-full items-center px-4 py-2 text-sm',
                                            active && 'bg-neutral-200/50',
                                          )}
                                          onClick={() => handleUpdateRole(member.id, 'admin')}
                                          disabled={role === 'admin' || updateRole.isPending}
                                        >
                                          <span className="mr-2">{getRoleIcon('admin', 12)}</span>
                                          Change to Admin
                                        </button>
                                      )}
                                    </Menu.Item>
                                    <Menu.Item>
                                      {({ active }) => (
                                        <button
                                          className={cn(
                                            'flex w-full items-center px-4 py-2 text-sm',
                                            active && 'bg-neutral-200/50',
                                          )}
                                          onClick={() => handleTransferOwnership(member.id, member.email)}
                                          disabled={transferOwnership.isPending}
                                        >
                                          <span className="mr-2">{getRoleIcon('owner', 12)}</span>
                                          Transfer Ownership
                                        </button>
                                      )}
                                    </Menu.Item>
                                  </>
                                )}

                                {/* Admins can only manage members, not other admins */}
                                {/* TODO */}
                                {true && (
                                  <Menu.Item>
                                    {({ active }) => (
                                      <button
                                        className={cn(
                                          'flex w-full items-center px-4 py-2 text-sm',
                                          active && 'bg-neutral-200/50',
                                        )}
                                        onClick={() => handleUpdateRole(member.id, 'admin')}
                                        disabled={updateRole.isPending}
                                      >
                                        <span className="mr-2">{getRoleIcon('admin', 12)}</span>
                                        Promote to Admin
                                      </button>
                                    )}
                                  </Menu.Item>
                                )}

                                <div className="my-1 border-t border-neutral-200"></div>

                                {/* Remove member option */}
                                {/* {(currentUserRole === 'owner' || (currentUserRole === 'admin' && role === 'member')) && ( */}
                                {/* TODO */}
                                {true && (
                                  <Menu.Item>
                                    {({ active }) => (
                                      <button
                                        className={cn(
                                          'flex w-full items-center px-4 py-2 text-sm text-red-600',
                                          active && 'bg-neutral-200/50',
                                        )}
                                        onClick={() => removeMember.mutate(member.id)}
                                        disabled={removeMember.isPending}
                                      >
                                        <Trash2 size={12} className="mr-2" />
                                        Remove
                                      </button>
                                    )}
                                  </Menu.Item>
                                )}
                              </Menu.Items>
                            </Menu>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* invites table ----------------------------------------------------- */}
        {invites.length > 0 && (
          <section className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
            <header className="bg-neutral-50 px-6 py-3 text-sm font-medium tracking-wide text-neutral-600">
              Pending Invites ({loadingInvites ? '...' : invites.length})
            </header>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-neutral-200">
                <tbody>
                  {loadingInvites ? (
                    <tr>
                      <td className="px-6 py-4 text-center text-neutral-400">Loading…</td>
                    </tr>
                  ) : (
                    invites.map((invite: any) => (
                      <tr key={invite.id} className="divide-x divide-neutral-200">
                        <td className="px-6 py-3 text-sm">{invite.email}</td>
                        <td className="px-4">
                          <span className={getRoleBadgeClasses(invite.role as RoleType)}>
                            <span className="mr-1">{getRoleIcon(invite.role as RoleType, 12)}</span>
                            {invite.role}
                          </span>
                        </td>
                        <td className="px-4 text-sm text-neutral-500">
                          {new Date(invite.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-4 text-right">
                          <button
                            className="text-red-600 hover:text-red-500"
                            onClick={() => handleCancelInvite(invite.id)}
                            disabled={cancelInvite.isPending}
                          >
                            <Trash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Confirmation modals */}
        {showCancelInviteConfirm && (
          <ConfirmationModal
            entityType="Invitation"
            entityName={invites.find((i: any) => i.id === inviteToCancel)?.email || ''}
            onClose={() => {
              setShowCancelInviteConfirm(false);
              setInviteToCancel(null);
            }}
            onSubmit={confirmCancelInvite}
            actionButtonText="Cancel Invitation"
            variant="destructive"
          />
        )}

        {showTransferConfirm && (
          <ConfirmationModal
            entityType="Ownership"
            entityName={transferToEmail}
            onClose={() => {
              setShowTransferConfirm(false);
              setTransferToMemberId(null);
              setTransferToEmail('');
            }}
            onSubmit={confirmTransferOwnership}
            actionButtonText="Transfer Ownership"
            variant="destructive"
            additionalDetails="Are you sure you want to transfer ownership of this organization? You will be demoted to an admin, and you cannot undo this action."
          />
        )}
      </div>
    </div>
  );
}
