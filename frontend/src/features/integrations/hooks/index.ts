import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type { GmailIntegrationCreate, GmailIntegrationUpdate, SlackIntegrationUpdate, SlackTestNotificationRequest } from '@/generated';

// Gmail integration hooks

export const useGmailIntegration = (orgId: number, options = { enabled: true }) =>
  useQuery({
    queryKey: ['integrations', 'gmail', orgId],
    queryFn: () => api.getGmailIntegration(orgId),
    enabled: !!orgId && options.enabled
  });

export const useCreateGmailIntegration = (orgId: number) => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (data: GmailIntegrationCreate) => api.createGmailIntegration(orgId, data),
    onSuccess: () => {
      toast.success('Gmail integration created successfully');
      qc.invalidateQueries({ queryKey: ['integrations', 'gmail', orgId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    }
  });
};

export const useUpdateGmailIntegration = (orgId: number) => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (data: GmailIntegrationUpdate) => api.updateGmailIntegration(orgId, data),
    onSuccess: () => {
      toast.success('Gmail integration updated successfully');
      qc.invalidateQueries({ queryKey: ['integrations', 'gmail', orgId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    }
  });
};

export const useDisableGmailIntegration = (orgId: number) => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: () => api.disableGmailIntegration(orgId),
    onSuccess: () => {
      toast.success('Gmail integration disabled successfully');
      qc.invalidateQueries({ queryKey: ['integrations', 'gmail', orgId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    }
  });
};

// Slack integration hooks

export const useSlackIntegration = (orgId: number, options = { enabled: true }) =>
  useQuery({
    queryKey: ['integrations', 'slack', orgId],
    queryFn: () => api.getSlackIntegration(orgId),
    enabled: !!orgId && options.enabled,
    retry: false // Don't retry 404s when integration doesn't exist
  });

export const useSlackChannels = (orgId: number, options = { enabled: true }) =>
  useQuery({
    queryKey: ['integrations', 'slack', 'channels', orgId],
    queryFn: () => api.getSlackChannels(orgId),
    enabled: !!orgId && options.enabled
  });

export const useSlackUsers = (orgId: number, options = { enabled: true }) =>
  useQuery({
    queryKey: ['integrations', 'slack', 'users', orgId],
    queryFn: () => api.getSlackUsers(orgId),
    enabled: !!orgId && options.enabled
  });

export const useUpdateSlackIntegration = (orgId: number) => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (data: SlackIntegrationUpdate) => api.updateSlackIntegration(orgId, data),
    onSuccess: () => {
      toast.success('Slack integration updated successfully');
      qc.invalidateQueries({ queryKey: ['integrations', 'slack', orgId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    }
  });
};

export const useDeleteSlackIntegration = (orgId: number) => {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: () => api.deleteSlackIntegration(orgId),
    onSuccess: () => {
      toast.success('Slack integration disconnected successfully');
      qc.invalidateQueries({ queryKey: ['integrations', 'slack', orgId] });
      qc.invalidateQueries({ queryKey: ['integrations', 'slack', 'channels', orgId] });
      qc.invalidateQueries({ queryKey: ['integrations', 'slack', 'users', orgId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    }
  });
};

export const useSendSlackTestNotification = (orgId: number) => {
  return useMutation({
    mutationFn: (data: SlackTestNotificationRequest) => api.sendSlackTestNotification(orgId, data),
    onSuccess: () => {
      toast.success('Test notification sent successfully!');
    },
    onError: (e: Error) => {
      toast.error(`Failed to send test notification: ${e.message}`);
    }
  });
};
