import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type { ApiKeyCreate } from '@/generated';

/**
 * Hook for fetching all API keys
 */
export const useApiKeys = (options = { enabled: true }) =>
  useQuery({ queryKey: ['api-keys'], queryFn: api.fetchApiKeys, enabled: options.enabled });

/**
 * Hook for fetching a specific API key
 */
export const useApiKey = (apiKeyId: number | undefined, options = { enabled: true }) =>
  useQuery({
    queryKey: ['api-keys', apiKeyId],
    queryFn: () => (apiKeyId !== undefined ? api.fetchApiKey(apiKeyId) : Promise.reject()),
    enabled: !!apiKeyId && options.enabled,
  });

/**
 * Hook for creating a new API key
 */
export const useCreateApiKey = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ApiKeyCreate) => api.createApiKey(body),
    onSuccess: () => {
      toast.success('API key created successfully');
      qc.invalidateQueries({ queryKey: ['api-keys'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

/**
 * Hook for revoking an API key
 */
export const useRevokeApiKey = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (apiKeyId: number) => api.revokeApiKey(apiKeyId),
    onSuccess: () => {
      toast.success('API key revoked successfully');
      qc.invalidateQueries({ queryKey: ['api-keys'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

/**
 * Hook for deleting an API key
 */
export const useDeleteApiKey = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (apiKeyId: number) => api.deleteApiKey(apiKeyId),
    onSuccess: () => {
      toast.success('API key deleted successfully');
      qc.invalidateQueries({ queryKey: ['api-keys'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};
