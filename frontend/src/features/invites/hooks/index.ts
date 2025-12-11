import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type { InviteCreate } from '@/generated';

// Queries
export const useMyInvitations = () =>
  useQuery({
    queryKey: ['invites', 'mine'],
    queryFn: () => api.fetchMyInvitations()
  });

export const useOrganizationInvites = (orgId: number) =>
  useQuery({
    queryKey: ['invites', 'org', orgId],
    queryFn: () => api.listOrganizationInvites(orgId),
    enabled: !!orgId
  });

// Mutations
export const useCreateInvite = (orgId: number) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: Omit<InviteCreate, 'organization_id'>) =>
      api.createInvite(orgId, { ...data, organization_id: orgId }),
    onSuccess: () => {
      toast.success('Invitation sent successfully');
      queryClient.invalidateQueries({ queryKey: ['invites', 'org', orgId] });
    },
    onError: (error: Error) => {
      toast.error(`Failed to send invitation: ${error.message}`);
    }
  });
};

export const useAcceptInvitation = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: api.acceptInvitation,
    onSuccess: () => {
      toast.success('Invitation accepted');
      queryClient.invalidateQueries({ queryKey: ['invites', 'mine'] });
      // Also invalidate user organizations since accepting an invite adds to orgs
      queryClient.invalidateQueries({ queryKey: ['organizations'] });
      // Explicitly invalidate the session to refresh user's memberships
      queryClient.invalidateQueries({ queryKey: ['session'] });
    },
    onError: (error: Error) => {
      toast.error(`Failed to accept invitation: ${error.message}`);
    }
  });
};

export const useCancelInvite = (orgId: number) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (inviteId: number) => api.cancelInvite(orgId, inviteId),
    onSuccess: () => {
      toast.success('Invitation cancelled');
      queryClient.invalidateQueries({ queryKey: ['invites', 'org', orgId] });
    },
    onError: (error: Error) => {
      toast.error(`Failed to cancel invitation: ${error.message}`);
    }
  });
};
