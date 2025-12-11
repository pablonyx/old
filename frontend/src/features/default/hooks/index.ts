import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { usePostHog } from 'posthog-js/react';
import * as api from '../api';

/**
 * Hook for getting the current session
 */
export const useSession = (options: {
  enabled?: boolean;
  initialData?: any;
} = {}) => {
  const query = useQuery({
    queryKey: ['session'],
    queryFn: api.getSession,
    staleTime: 1000 * 60 * 5, // 5 minutes
    enabled: options.enabled !== false, // Default to true
    initialData: options.initialData,
  });

  // Add a refreshSession utility function
  const queryClient = useQueryClient();
  const refreshSession = async () => {
    await queryClient.invalidateQueries({ queryKey: ['session'] });
    return queryClient.refetchQueries({ queryKey: ['session'] });
  };

  return {
    ...query,
    refreshSession,
  };
};

/**
 * Hook for getting detailed user info
 */
export const useMe = (options = { enabled: true }) => {
  return useQuery({
    queryKey: ['me'],
    queryFn: api.getMe,
    staleTime: 1000 * 60 * 5, // 5 minutes
    enabled: options.enabled,
  });
};

/**
 * Hook for user logout
 */
export const useLogout = () => {
  const queryClient = useQueryClient();
  const posthog = usePostHog();

  return useMutation({
    mutationFn: api.logout,
    onSuccess: () => {
      // Clear React Query cache
      queryClient.invalidateQueries({ queryKey: ['session'] });
      queryClient.invalidateQueries({ queryKey: ['me'] });

      // Reset PostHog to clear user identification
      if (posthog) {
        posthog.reset();
      }

      // Clear all client-side storage
      localStorage.clear();
      sessionStorage.clear();

      // Clear all cookies accessible from JavaScript
      document.cookie.split(";").forEach((c) => {
        document.cookie = c.replace(/^ +/, "").replace(/=.*/, "=;expires=" + new Date().toUTCString() + ";path=/");
      });

      // Use hard navigation to ensure clean state
      window.location.href = '/login';

      toast.success('Logged out successfully');
    },
    onError: (error: any) => {
      toast.error(`Logout failed: ${error instanceof Error ? error.message : 'Unknown error'}`);

      // Reset PostHog even on error
      if (posthog) {
        posthog.reset();
      }

      // Even on error, clear client state and redirect
      localStorage.clear();
      sessionStorage.clear();
      window.location.href = '/login';
    }
  });
};

/**
 * Hook for redirecting to login
 */
export const useLogin = () => {
  return useMutation({
    mutationFn: (cliCallback?: string) => api.login(cliCallback),
  });
};

/**
 * Hook for checking API health
 */
export const useHealthCheck = () => {
  return useQuery({
    queryKey: ['health'],
    queryFn: api.healthCheck,
    staleTime: 1000 * 60, // 1 minute
  });
};
