'use client';

import { useEffect, useState } from 'react';
import { useSessionCtx } from '@/shared/context/session-context';

import Image from 'next/image';
import { Mail, UserPlus, User as UserIcon, MoreHorizontal, Trash2 } from 'lucide-react';

import { Menu } from '@headlessui/react';
import { cn } from '@/lib/utils';
import { Button } from '@shared/ui/button';
import { toast } from 'sonner';
import { ConfirmationModal } from '@/components/modals/confirmation-modal';
import {
  RoleSelector,
  getRoleIcon,
  getRoleBadgeClasses,
  RoleType,
} from '@shared/ui/role-selector';
import {
  Credenza,
  CredenzaTrigger,
  CredenzaContent,
  CredenzaHeader,
  CredenzaTitle,
  CredenzaDescription,
  CredenzaFooter,
} from '@shared/ui/credenza';

import { useOrganizationMembers, useUpdateMemberRole, useRemoveMember, useTransferOwnership } from '@/features/organizations/hooks';
import { useOrganizationInvites, useCreateInvite, useCancelInvite } from '@/features/invites/hooks';
import { EmptyState } from '@/shared/ui/empty-state';
import { Users } from 'lucide-react';


export default function MembersPage() {
  const { currentOrg, isLoading, user } = useSessionCtx();
  const orgId = currentOrg?.id;

  // Query hooks
  const {
    data: members = [],
    isLoading: isLoadingMembers,
    refetch: refetchMembers
  } = useOrganizationMembers(orgId || 0, !!orgId);

  const {
    data: invites = [],
    isLoading: isLoadingInvites,
    refetch: refetchInvites
  } = useOrganizationInvites(orgId || 0);

  // Mutation hooks
  const createInviteMutation = useCreateInvite(orgId || 0);
  const cancelInviteMutation = useCancelInvite(orgId || 0);
  const updateRoleMutation = useUpdateMemberRole(orgId || 0);
  const removeMemberMutation = useRemoveMember(orgId || 0);
  const transferOwnershipMutation = useTransferOwnership(orgId || 0);

  // Local state
  const [currentUserRole, setCurrentUserRole] = useState<RoleType | null>(null);
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [inviteForm, setInviteForm] = useState({ email: '', role: 'member' as RoleType });
  const [isSubmittingInvite, setIsSubmittingInvite] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [showTransferConfirm, setShowTransferConfirm] = useState(false);
  const [transferTargetId, setTransferTargetId] = useState<number | null>(null);
  const [showCancelInviteModal, setShowCancelInviteModal] = useState(false);
  const [inviteToCancel, setInviteToCancel] = useState<number | null>(null);
  const [showRemoveMemberModal, setShowRemoveMemberModal] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<number | null>(null);

  // Find current user's role
  useEffect(() => {
    if (user && members.length > 0) {
      const currentMember = members.find(m => m.id === user.id);
      if (currentMember) {
        setCurrentUserRole(currentMember.role as RoleType);
      }
    }
  }, [members, user]);

  const handleSendInvite = async (e: React.FormEvent) => {

    e.preventDefault();
    if (!orgId) return;

    setIsSubmittingInvite(true);
    setInviteError('');

    try {
      await createInviteMutation.mutateAsync({
        email: inviteForm.email,
        role: inviteForm.role,
      });

      setInviteForm({ email: '', role: 'member' });
      setShowInviteForm(false);
      refetchInvites();
    } catch (error) {
      console.error('Failed to send invite:', error);
      const errorMsg =
        error instanceof Error ? error.message : 'Failed to send invitation. Please try again.';
      setInviteError(errorMsg);
    } finally {
      setIsSubmittingInvite(false);
    }
  };

  const handleCancelInvite = (inviteId: number) => {
    setInviteToCancel(inviteId);
    setShowCancelInviteModal(true);
  };

  const confirmCancelInvite = async () => {
    if (!inviteToCancel) return;

    try {
      await cancelInviteMutation.mutateAsync(inviteToCancel);
      setShowCancelInviteModal(false);
      setInviteToCancel(null);
    } catch (error) {
      console.error('Failed to cancel invite:', error);
    }
  };

  const handleUpdateRole = async (userId: number, role: 'admin' | 'member') => {
    if (!orgId) return;

    try {
      await updateRoleMutation.mutateAsync({ userId, role });
    } catch (error) {
      console.error('Failed to update role:', error);
    }
  };

  const handleRemoveMember = (userId: number) => {
    setMemberToRemove(userId);
    setShowRemoveMemberModal(true);
  };

  const confirmRemoveMember = async () => {
    if (!memberToRemove) return;

    try {
      await removeMemberMutation.mutateAsync(memberToRemove);
      setShowRemoveMemberModal(false);
      setMemberToRemove(null);
    } catch (error) {
      console.error('Failed to remove member:', error);
    }
  };

  const handleTransferOwnership = (userId: number) => {
    setTransferTargetId(userId);
    setShowTransferConfirm(true);
  };

  const confirmTransferOwnership = async () => {
    if (!transferTargetId) return;

    try {
      await transferOwnershipMutation.mutateAsync(transferTargetId);
      refetchMembers();
      setShowTransferConfirm(false);
      toast.success('Organization ownership transferred successfully');
    } catch (error) {
      console.error('Failed to transfer ownership:', error);
      toast.error('Failed to transfer ownership');
    }
  };

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-12 w-48 rounded bg-gray-200"></div>
        <div className="h-64 rounded bg-gray-200"></div>
      </div>
    );
  }

  if (!currentOrg) {
    return (
      <div className="py-12 text-center">
        <p>No organization selected.</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[100%] items-start justify-start gap-6 px-2 text-zinc-800">
      <div className="flex w-full justify-between">
        <div className="flex items-start justify-end">
          <Credenza open={showInviteForm} onOpenChange={setShowInviteForm}>
            <CredenzaTrigger asChild>
              <Button className="flex flex-none items-center gap-2 text-xs">
                <UserPlus size={12} />
                Invite Member
              </Button>
            </CredenzaTrigger>
            <form onSubmit={handleSendInvite}>
              <CredenzaContent className="bg-white p-6">
                <CredenzaHeader>
                  <div className="space-y-4">
                    <CredenzaTitle>Invite New Member</CredenzaTitle>
                    <CredenzaDescription>
                      Send an invitation to a colleague to join your organization.
                    </CredenzaDescription>
                    {inviteError && (
                      <div className="bg-destructive/10 text-destructive border-destructive/20 mb-4 rounded-md border p-3 text-sm">
                        {inviteError}
                      </div>
                    )}
                    <div>
                      <label
                        htmlFor="email"
                        className="mb-1 block text-sm font-medium text-neutral-700"
                      >
                        Email Address
                      </label>
                      <div className="relative">
                        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                          <Mail size={16} className="text-neutral-400" />
                        </div>
                        <input
                          type="email"
                          id="email"
                          name="email"
                          value={inviteForm.email}
                          onChange={e => setInviteForm({ ...inviteForm, email: e.target.value })}
                          required
                          className="bg-background block w-full rounded-md border border-neutral-200 px-3 py-2 pl-10 text-neutral-900 shadow-sm focus:border-neutral-400 focus:ring-neutral-400"
                          placeholder="colleague@company.com"
                        />
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="role"
                        className="mb-1 block text-sm font-medium text-neutral-700"
                      >
                        Role
                      </label>
                      <RoleSelector
                        value={inviteForm.role}
                        onChange={role => setInviteForm({ ...inviteForm, role })}
                        showOwnerOption={currentUserRole === 'owner'}
                      />
                      <p className="mt-1 text-sm text-neutral-500">
                        <strong>Members</strong> can view and run tests. <strong>Admins</strong> can
                        manage tests and invite team members. <strong>Owners</strong> have full
                        control over the organization.
                      </p>
                    </div>
                  </div>
                </CredenzaHeader>
                <CredenzaFooter>
                  <Button type="button" variant="secondary" onClick={() => setShowInviteForm(false)}>
                    Cancel
                  </Button>
                  <Button onClick={handleSendInvite} type="submit" disabled={isSubmittingInvite || createInviteMutation.isPending}>
                    {isSubmittingInvite || createInviteMutation.isPending ? 'Sending...' : 'Send Invite'}
                  </Button>
                </CredenzaFooter>
              </CredenzaContent>
            </form>
          </Credenza>
        </div>
      </div>

      {/* Transfer Ownership Confirmation */}
      {
        showTransferConfirm && (
          <div className="bg-opacity-50 fixed inset-0 z-50 flex items-center justify-center bg-black">
            <div className="w-full max-w-md rounded-lg bg-white p-6">
              <h3 className="mb-4 text-lg font-medium">Transfer Ownership</h3>
              <p className="mb-4 text-neutral-700">
                Are you sure you want to transfer ownership of this organization? You will be demoted
                to an admin, and you cannot undo this action.
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setShowTransferConfirm(false);
                    setTransferTargetId(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  onClick={confirmTransferOwnership}
                  disabled={transferOwnershipMutation.isPending}
                >
                  {transferOwnershipMutation.isPending ? 'Transferring...' : 'Transfer Ownership'}
                </Button>
              </div>
            </div>
          </div>
        )
      }

      {/* Current Members Section */}
      <div className="mb-8">
        <h3 className="mb-3 text-lg font-medium">
          Team Members ({isLoadingMembers ? '...' : members.length})
        </h3>
        <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
          <table className="min-w-full divide-y divide-neutral-200">
            <thead className="bg-neutral-50">
              <tr>
                <th
                  scope="col"
                  className="px-6 py-3 text-left text-xs font-medium tracking-wider text-neutral-500 uppercase"
                >
                  User
                </th>
                <th
                  scope="col"
                  className="px-6 py-3 text-left text-xs font-medium tracking-wider text-neutral-500 uppercase"
                >
                  Role
                </th>
                <th scope="col" className="relative px-6 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 bg-white">
              {isLoadingMembers ? (
                <tr>
                  <td
                    colSpan={3}
                    className="px-6 py-4 text-center whitespace-nowrap text-neutral-500"
                  >
                    Loading members...
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={3} className="p-0">
                    <EmptyState
                      icon={Users}
                      title="No team members yet"
                      description="Invite colleagues to collaborate on your tests"
                      variant="subtle"
                      size="sm"
                      action={{
                        label: "Invite Member",
                        onClick: () => setShowInviteForm(true),
                        variant: "outline"
                      }}
                    />
                  </td>
                </tr>
              ) : (
                members.map(member => {
                  const memberRole = member.role as RoleType;

                  return (
                    <tr key={member.id} className="hover:bg-neutral-50">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center">
                          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-neutral-100">
                            {member.profile_picture_url ? (
                              <Image
                                src={member.profile_picture_url}
                                alt=""
                                width={40}
                                height={40}
                                className="h-10 w-10 rounded-full object-cover"
                              />
                            ) : (
                              <UserIcon className="h-5 w-5 text-neutral-400" />
                            )}
                          </div>
                          <div className="ml-4">
                            <div className="text-sm font-medium text-neutral-900">
                              {member.first_name && member.last_name
                                ? `${member.first_name} ${member.last_name}`
                                : member.email || ''}
                            </div>
                            <div className="text-sm text-neutral-500">{member.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span className={getRoleBadgeClasses(memberRole)}>
                          <span className="mr-1">{getRoleIcon(memberRole, 12)}</span>
                          {memberRole}
                        </span>
                      </td>

                      <td className="px-6 py-4 text-right text-sm font-medium whitespace-nowrap">
                        {/* Only show actions if current user is admin or owner */}
                        {currentUserRole &&
                          (currentUserRole === 'owner' || currentUserRole === 'admin') &&
                          // Don't show actions for own account
                          member.id !== user?.id && (
                            <Menu as="div" className="relative ml-2">
                              <Menu.Button className="text-neutral-400 hover:text-neutral-500">
                                <MoreHorizontal size={16} />
                              </Menu.Button>
                              <Menu.Items className="ring-opacity-5 absolute right-0 z-10 mt-1 w-48 origin-top-right rounded-md bg-white py-1 shadow-lg ring-1 ring-black focus:outline-none">
                                {/* Role change options */}
                                {currentUserRole === 'owner' && memberRole !== 'owner' && (
                                  <>
                                    <Menu.Item>
                                      {({ active }: { active: boolean }) => (
                                        <button
                                          className={cn(
                                            active ? 'bg-neutral-100' : '',
                                            'flex w-full items-center px-4 py-2 text-sm text-neutral-700'
                                          )}
                                          onClick={() => handleUpdateRole(member.id, 'member')}
                                          disabled={memberRole === 'member' || updateRoleMutation.isPending}
                                        >
                                          <span className="mr-2">{getRoleIcon('member')}</span>
                                          Change to Member
                                        </button>
                                      )}
                                    </Menu.Item>
                                    <Menu.Item>
                                      {({ active }: { active: boolean }) => (
                                        <button
                                          className={cn(
                                            active ? 'bg-neutral-100' : '',
                                            'flex w-full items-center px-4 py-2 text-sm text-neutral-700'
                                          )}
                                          onClick={() => handleUpdateRole(member.id, 'admin')}
                                          disabled={memberRole === 'admin' || updateRoleMutation.isPending}
                                        >
                                          <span className="mr-2">{getRoleIcon('admin')}</span>
                                          Change to Admin
                                        </button>
                                      )}
                                    </Menu.Item>
                                    {/* Transfer ownership option */}
                                    <Menu.Item>
                                      {({ active }: { active: boolean }) => (
                                        <button
                                          className={cn(
                                            active ? 'bg-neutral-100' : '',
                                            'flex w-full items-center px-4 py-2 text-sm text-neutral-700'
                                          )}
                                          onClick={() => handleTransferOwnership(member.id)}
                                          disabled={transferOwnershipMutation.isPending}
                                        >
                                          <span className="mr-2">{getRoleIcon('owner')}</span>
                                          Transfer Ownership
                                        </button>
                                      )}
                                    </Menu.Item>
                                  </>
                                )}

                                {/* Admins can only manage members, not other admins */}
                                {currentUserRole === 'admin' && memberRole === 'member' && (
                                  <Menu.Item>
                                    {({ active }: { active: boolean }) => (
                                      <button
                                        className={cn(
                                          active ? 'bg-neutral-100' : '',
                                          'flex w-full items-center px-4 py-2 text-sm text-neutral-700'
                                        )}
                                        onClick={() => handleUpdateRole(member.id, 'admin')}
                                        disabled={updateRoleMutation.isPending}
                                      >
                                        <span className="mr-2">{getRoleIcon('admin')}</span>
                                        Promote to Admin
                                      </button>
                                    )}
                                  </Menu.Item>
                                )}

                                <div className="my-1 border-t border-neutral-200"></div>

                                {/* Remove member option (owners can remove anyone, admins can only remove members) */}
                                {(currentUserRole === 'owner' ||
                                  (currentUserRole === 'admin' && memberRole === 'member')) && (
                                    <Menu.Item>
                                      {({ active }: { active: boolean }) => (
                                        <button
                                          className={cn(
                                            active ? 'bg-neutral-100' : '',
                                            'flex w-full items-center px-4 py-2 text-sm text-red-600'
                                          )}
                                          onClick={() => handleRemoveMember(member.id)}
                                          disabled={removeMemberMutation.isPending}
                                        >
                                          <Trash2 size={16} className="mr-2" />
                                          Remove from Organization
                                        </button>
                                      )}
                                    </Menu.Item>
                                  )}
                              </Menu.Items>
                            </Menu>
                          )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pending Invites Section */}
      {
        invites.length > 0 && (
          <div>
            <h3 className="mb-3 text-lg font-medium">
              Pending Invites ({isLoadingInvites ? '...' : invites.length})
            </h3>
            <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
              <table className="min-w-full divide-y divide-neutral-200">
                <thead className="bg-neutral-50">
                  <tr>
                    <th
                      scope="col"
                      className="px-6 py-3 text-left text-xs font-medium tracking-wider text-neutral-500 uppercase"
                    >
                      Email
                    </th>
                    <th
                      scope="col"
                      className="px-6 py-3 text-left text-xs font-medium tracking-wider text-neutral-500 uppercase"
                    >
                      Role
                    </th>
                    <th
                      scope="col"
                      className="px-6 py-3 text-left text-xs font-medium tracking-wider text-neutral-500 uppercase"
                    >
                      Invited
                    </th>
                    <th scope="col" className="relative px-6 py-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 bg-white">
                  {isLoadingInvites ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-6 py-4 text-center whitespace-nowrap text-neutral-500"
                      >
                        Loading invitations...
                      </td>
                    </tr>
                  ) : (
                    invites.map(invite => (
                      <tr key={invite.id} className="hover:bg-neutral-50">
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="text-sm text-neutral-900">{invite.email}</div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className={getRoleBadgeClasses(invite.role as RoleType)}>
                            <span className="mr-1">{getRoleIcon(invite.role as RoleType, 12)}</span>
                            {invite.role}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-sm whitespace-nowrap text-neutral-500">
                          {new Date(invite.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-6 py-4 text-right text-sm font-medium whitespace-nowrap">
                          <button
                            onClick={() => handleCancelInvite(invite.id)}
                            className="text-red-950 hover:text-red-700"
                            disabled={cancelInviteMutation.isPending}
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
          </div>
        )
      }

      {/* Cancel Invite Confirmation Modal */}
      {
        showCancelInviteModal && (
          <ConfirmationModal
            entityType="Invitation"
            entityName={invites.find(i => i.id === inviteToCancel)?.email || ''}
            onClose={() => {
              setShowCancelInviteModal(false);
              setInviteToCancel(null);
            }}
            onSubmit={confirmCancelInvite}
            actionButtonText="Cancel Invitation"
            variant="destructive"
          />
        )
      }

      {/* Remove Member Confirmation Modal */}
      {
        showRemoveMemberModal && (
          <ConfirmationModal
            entityType="Member"
            entityName={members.find(m => m.id === memberToRemove)?.email || ''}
            onClose={() => {
              setShowRemoveMemberModal(false);
              setMemberToRemove(null);
            }}
            onSubmit={confirmRemoveMember}
            actionButtonText="Remove"
            variant="destructive"
          />
        )
      }
    </div >
  );
}
