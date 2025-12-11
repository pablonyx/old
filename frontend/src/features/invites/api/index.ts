import { makeClient } from '@/shared/api/client';
import { InvitesApi, InviteCreate } from '@/generated';

const sdk = makeClient(InvitesApi);

// Queries
export const fetchMyInvitations = () =>
  sdk.getMyInvitationsApiV1InvitesMineGet({});

export const listOrganizationInvites = (orgId: number) =>
  sdk.listOrganizationInvitesApiV1OrgsOrgIdInvitesGet({ orgId });

// Mutations
export const createInvite = (orgId: number, body: InviteCreate) =>
  sdk.createInviteApiV1OrgsOrgIdInvitesPost({
    orgId,
    inviteCreate: body
  });

export const acceptInvitation = (token: string) =>
  sdk.acceptInvitationApiV1InvitesAcceptPost({
    inviteAccept: { token }
  });

export const cancelInvite = (orgId: number, inviteId: number) =>
  sdk.cancelInviteApiV1OrgsOrgIdInvitesInviteIdDelete({
    orgId,
    inviteId
  });

export { sdk as _sdk }; // Export for advanced usage
