// features/account/hooks/index.ts
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type {
  UserUpdate,
  OrganizationUpdate,
  OrganizationPreferences,
} from '@/generated';

/* ───────────── profile ─────────────────────────────────────────────── */

export const useCurrentUser = () =>
  useQuery({ queryKey: ['currentUser'], queryFn: api.fetchCurrentUser });

export const useUpdateUserProfile = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UserUpdate) => api.updateUserProfile(body),
    onSuccess: () => {
      toast.success('Profile updated');
      qc.invalidateQueries({ queryKey: ['currentUser'] });
    },
    onError: (e) => {
      toast.error((e as Error).message);
    },
  });
};

export const useUploadProfileImage = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: string) => api.uploadProfileImage(data),
    onSuccess: () => {
      toast.success('Profile image uploaded');
      qc.invalidateQueries({ queryKey: ['currentUser'] });
    },
  });
}
/* ───────────── organizations ───────────────────────────────────────── */

export const useOrganization = (orgId: number, enabled = true) =>
  useQuery({
    queryKey: ['organization', orgId],
    queryFn: () => api.fetchOrganization(orgId),
    enabled: !!orgId && enabled,
  });

export const useUpdateOrganization = (orgId: number) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OrganizationUpdate) => api.updateOrganization(orgId, body),
    onSuccess: () => {
      toast.success('Organization updated');
      qc.invalidateQueries({ queryKey: ['organization', orgId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export const useUploadOrganizationLogo = (orgId: number) =>
  useMutation({ mutationFn: (data: string) => api.uploadOrganizationLogo(orgId, data) });

/* ───────────── organization preferences ───────────────────────────── */

export const useOrganizationPreferences = (orgId: number, enabled = true) =>
  useQuery({
    queryKey: ['organizationPreferences', orgId],
    queryFn: () => api.fetchOrganizationPreferences(orgId),
    enabled: !!orgId && enabled,
  });

export const useUpdateOrganizationPreferences = (orgId: number) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (preferences: OrganizationPreferences) =>
      api.updateOrganizationPreferences(orgId, { preferences }),
    onSuccess: () => {
      toast.success('Preferences updated');
      qc.invalidateQueries({ queryKey: ['organizationPreferences', orgId] });
      // Also invalidate session to update current org preferences
      qc.invalidateQueries({ queryKey: ['session'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

/* ───────────── linear integration ─────────────────────────────────── */

export const useLinearIntegration = (orgId: number, enabled = true) =>
  useQuery({
    queryKey: ['linearIntegration', orgId],
    queryFn: () => api.getLinearIntegration(orgId).catch(() => null),
    enabled: !!orgId && enabled,
    retry: false, // Don't retry if integration doesn't exist
  });

export const useDisconnectLinear = (orgId: number) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.disconnectLinear(orgId),
    onSuccess: () => {
      toast.success('Linear integration disconnected');
      qc.invalidateQueries({ queryKey: ['linearIntegration', orgId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export const useLinearTeams = (orgId: number, enabled = true) =>
  useQuery({
    queryKey: ['linearTeams', orgId],
    queryFn: () => api.getLinearTeams(orgId).catch(() => []),
    enabled: !!orgId && enabled,
    retry: false,
  });

export const useUpdateLinearIntegration = (orgId: number) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (defaultTeamId: string) => api.updateLinearIntegration(orgId, defaultTeamId),
    onSuccess: () => {
      toast.success('Default team updated');
      qc.invalidateQueries({ queryKey: ['linearIntegration', orgId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

/* ───────────── members ─────────────────────────────────────────────── */

export const useOrganizationMembers = (orgId: number, enabled = true) =>
  useQuery({
    queryKey: ['orgMembers', orgId],
    queryFn: () => api.fetchOrganizationMembers(orgId),
    enabled: !!orgId && enabled,
  });

export const useOrganizationMembersAndInvites = (orgId: number, enabled = true) =>
  useQuery({
    queryKey: ['orgMembersAndInvites', orgId],
    queryFn: () => api.fetchOrganizationMembersAndInvites(orgId),
    enabled: !!orgId && enabled,
  });

export const useUpdateMemberRole = (orgId: number) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: number; role: 'admin' | 'member' }) =>
      api.updateMemberRole(orgId, userId, role),
    onSuccess: () => {
      toast.success('Role updated');
      qc.invalidateQueries({ queryKey: ['orgMembers', orgId] });
      qc.invalidateQueries({ queryKey: ['orgMembersAndInvites', orgId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export const useRemoveMember = (orgId: number) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: number) => api.removeMember(orgId, userId),
    onSuccess: () => {
      toast.success('Member removed');
      qc.invalidateQueries({ queryKey: ['orgMembers', orgId] });
      qc.invalidateQueries({ queryKey: ['orgMembersAndInvites', orgId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export const useTransferOwnership = (orgId: number) =>
  useMutation({ mutationFn: (userId: number) => api.transferOwnership(orgId, userId) });

/* ───────────── organization variables ────────────────────────────── */

export const useOrganizationVariables = (orgId: number, includeSecrets = true, enabled = true) =>
  useQuery({
    queryKey: ['organizationVariables', orgId, includeSecrets],
    queryFn: () => api.fetchOrganizationVariables(orgId, includeSecrets),
    enabled: !!orgId && enabled,
  });
