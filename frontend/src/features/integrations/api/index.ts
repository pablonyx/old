import { makeClient } from '@/shared/api/client';
import {
  IntegrationsApi,
  GmailIntegrationCreate,
  GmailIntegrationUpdate,
  SlackIntegrationUpdate,
  SlackTestNotificationRequest
} from '@/generated';

const sdk = makeClient(IntegrationsApi);

// Gmail queries
export const getGmailIntegration = (orgId: number) =>
  sdk.getGmailIntegrationApiV1OrgsOrgIdIntegrationsGmailGet({ orgId });

// Gmail mutations
export const createGmailIntegration = (orgId: number, body: GmailIntegrationCreate) =>
  sdk.createGmailIntegrationApiV1OrgsOrgIdIntegrationsGmailPost({
    orgId,
    gmailIntegrationCreate: body
  });

export const updateGmailIntegration = (orgId: number, body: GmailIntegrationUpdate) =>
  sdk.updateGmailIntegrationApiV1OrgsOrgIdIntegrationsGmailPatch({
    orgId,
    gmailIntegrationUpdate: body
  });

export const disableGmailIntegration = (orgId: number) =>
  sdk.disableGmailIntegrationApiV1OrgsOrgIdIntegrationsGmailDelete({ orgId });

// Slack queries
export const getSlackIntegration = (orgId: number) =>
  sdk.getSlackIntegrationApiV1OrgsOrgIdIntegrationsSlackGet({ orgId });

export const getSlackChannels = (orgId: number) =>
  sdk.listSlackChannelsApiV1OrgsOrgIdIntegrationsSlackChannelsGet({ orgId });

export const getSlackUsers = (orgId: number) =>
  sdk.listSlackUsersApiV1OrgsOrgIdIntegrationsSlackUsersGet({ orgId });

// Slack mutations
export const updateSlackIntegration = (orgId: number, body: SlackIntegrationUpdate) =>
  sdk.updateSlackIntegrationApiV1OrgsOrgIdIntegrationsSlackPatch({
    orgId,
    slackIntegrationUpdate: body
  });

export const deleteSlackIntegration = (orgId: number) =>
  sdk.deleteSlackIntegrationApiV1OrgsOrgIdIntegrationsSlackDelete({ orgId });

export const sendSlackTestNotification = (orgId: number, body: SlackTestNotificationRequest) =>
  sdk.sendTestSlackNotificationApiV1OrgsOrgIdIntegrationsSlackTestPost({
    orgId,
    slackTestNotificationRequest: body
  });

export { sdk as _sdk };
