import { makeClient } from '@/shared/api/client';
import { OrganizationsApi, ProfileApi } from '@/generated';
import type {
  UserPublic as UserRead,
  UserUpdate,
  OrganizationCreate,
  OrganizationRead,
  OrganizationUpdate,
  OrganizationPreferences,
  OrganizationPreferencesUpdate,
  OrganizationMember,
  OrganizationMembersAndInvites,
  OrganizationVariablesRead,
} from '@/generated';

const profileApi = makeClient(ProfileApi);
const orgsApi = makeClient(OrganizationsApi);

/* ───────────── profile ─────────────────────────────────────────────── */

export const fetchCurrentUser = async (): Promise<UserRead> => {
  const response = await profileApi.getCurrentUserProfileApiV1MeGet({});
  return response as unknown as UserRead;
};

export const updateUserProfile = async (body: UserUpdate): Promise<UserRead> => {
  const response = await profileApi.updateCurrentUserApiV1MePatch({ userUpdate: body });
  return response as unknown as UserRead;
};

export const uploadProfileImage = async (data: string): Promise<{ url: string }> => {
  const response = await profileApi.uploadProfileImageApiV1MeUploadImagePost({ data });
  return response as unknown as { url: string };
};

/* ───────────── organizations ───────────────────────────────────────── */

export const createOrganization = (body: OrganizationCreate): Promise<OrganizationRead> =>
  orgsApi.createOrganizationApiV1OrgsPost({ organizationCreate: body });

export const fetchOrganization = (orgId: number): Promise<OrganizationRead> =>
  orgsApi.getOrganizationApiV1OrgsOrgIdGet({ orgId });

export const updateOrganization = (
  orgId: number,
  body: OrganizationUpdate
): Promise<OrganizationRead> =>
  orgsApi.updateOrganizationApiV1OrgsOrgIdPatch({ orgId, organizationUpdate: body });

export const uploadOrganizationLogo = async (
  orgId: number,
  data: string
): Promise<{ url: string }> => {
  const response = await orgsApi.uploadOrganizationLogoApiV1OrgsOrgIdUploadLogoPost({ orgId, data });
  return response as unknown as { url: string };
};

/* ───────────── organization preferences ───────────────────────────── */

export const fetchOrganizationPreferences = (
  orgId: number
): Promise<OrganizationPreferences> =>
  orgsApi.getOrganizationPreferencesApiV1OrgsOrgIdPreferencesGet({ orgId });

export const updateOrganizationPreferences = (
  orgId: number,
  preferences: OrganizationPreferencesUpdate
): Promise<OrganizationPreferences> =>
  orgsApi.updateOrganizationPreferencesApiV1OrgsOrgIdPreferencesPatch({
    orgId,
    organizationPreferencesUpdate: preferences,
  });

/* ───────────── linear integration ─────────────────────────────────── */

export const getLinearIntegration = async (orgId: number) => {
  const response = await fetch(`/api/v1/orgs/${orgId}/linear`);
  if (!response.ok) {
    if (response.status === 404) return null;
    throw new Error('Failed to fetch Linear integration');
  }
  return response.json();
};

export const disconnectLinear = async (orgId: number) => {
  const response = await fetch(`/api/v1/orgs/${orgId}/linear`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Failed to disconnect Linear');
  return response.json();
};

export const getLinearTeams = async (orgId: number) => {
  const response = await fetch(`/api/v1/orgs/${orgId}/linear/teams`);
  if (!response.ok) throw new Error('Failed to fetch Linear teams');
  return response.json();
};

export const updateLinearIntegration = async (orgId: number, defaultTeamId: string) => {
  const response = await fetch(`/api/v1/orgs/${orgId}/linear`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ default_team_id: defaultTeamId }),
  });
  if (!response.ok) throw new Error('Failed to update Linear integration');
  return response.json();
};

/* ───────────── members ─────────────────────────────────────────────── */

export const fetchOrganizationMembers = (
  orgId: number
): Promise<Array<OrganizationMember>> =>
  orgsApi.listOrganizationMembersApiV1OrgsOrgIdMembersGet({ orgId });

export const fetchOrganizationMembersAndInvites = (
  orgId: number
): Promise<OrganizationMembersAndInvites> =>
  orgsApi.getOrganizationMembersAndInvitesApiV1OrgsOrgIdMembersAndInvitesGet({ orgId });

export const updateMemberRole = (
  orgId: number,
  userId: number,
  role: 'admin' | 'member'
): Promise<OrganizationMember> =>
  orgsApi.updateMemberRoleApiV1OrgsOrgIdMembersUserIdPatch({ orgId, userId, membershipUpdate: { role } });

export const removeMember = (orgId: number, userId: number): Promise<void> =>
  orgsApi.removeMemberApiV1OrgsOrgIdMembersUserIdDelete({ orgId, userId });

export const transferOwnership = async (orgId: number, userId: number): Promise<any> => {
  const response = await fetch(`/api/v1/orgs/${orgId}/transfer-ownership`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ new_owner_id: userId }),
  });
  if (!response.ok) throw new Error('Failed to transfer ownership');
  return response.json();
};

/* ───────────── organization variables ────────────────────────────── */

export const fetchOrganizationVariables = (
  orgId: number,
  includeSecrets: boolean = true
): Promise<OrganizationVariablesRead> =>
  orgsApi.getOrganizationVariablesApiV1OrgsOrgIdVariablesGet({ orgId, includeSecrets });
