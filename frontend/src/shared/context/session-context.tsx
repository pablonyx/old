'use client';

import React, { createContext, useContext, useEffect } from 'react';
import { useSession } from '@/features/default/hooks';
import type { SessionResponse } from '@/generated';
import { UseQueryResult } from '@tanstack/react-query';
import { usePostHog } from 'posthog-js/react';

// Define the shape of our session context
export interface SessionContextValue {
  data: SessionResponse | undefined;
  user: SessionResponse['user'] | undefined;
  currentOrg: SessionResponse['current_org'] | undefined;
  memberships: SessionResponse['memberships'] | undefined;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  isUnauthenticated: boolean;
  refreshSession: () => Promise<any>;
}

// Create context with a default undefined value
export const SessionContext = createContext<SessionContextValue | undefined>(undefined);

// Hook to use session context
export const useSessionContext = () => {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error('useSessionContext must be used within a SessionProvider');
  }
  return context;
};

// Export renamed to avoid confusion with the feature hook
export { useSessionContext as useSession };

interface SessionProviderProps {
  children: React.ReactNode;
  initialData?: SessionResponse;
}

export const SessionProvider: React.FC<SessionProviderProps> = ({
  children,
  initialData
}) => {
  const posthog = usePostHog();

  // Pass initialData to useSession for hydration
  const sessionQuery = useSession({
    initialData,
    enabled: true
  });

  const {
    data,
    isLoading,
    isError,
    error,
    refreshSession
  } = sessionQuery as UseQueryResult<SessionResponse, Error> & { refreshSession: () => Promise<any> };

  // Improved authentication check that better handles all edge cases
  const isUnauthenticated = !isLoading && (
    !data?.user?.id ||
    isError && (
      error?.message?.includes('401') ||
      error?.message?.includes('unauthorized')
    )
  );

  // Extract commonly used session data
  const user = data?.user;
  const currentOrg = data?.current_org;
  const memberships = data?.memberships;

  // Identify user in PostHog when user data loads
  useEffect(() => {
    if (posthog && user?.id && !isLoading) {
      // Construct user name
      const userName = user.first_name || user.last_name
        ? `${user.first_name || ''} ${user.last_name || ''}`.trim()
        : user.email;

      // Identify user with their database ID
      posthog.identify(user.id.toString(), {
        email: user.email,
        name: userName,
        role: user.role,
        organization_id: currentOrg?.id,
        organization_name: currentOrg?.name,
      });
    } else if (posthog && isUnauthenticated && !isLoading) {
      // Reset PostHog when user is unauthenticated
      posthog.reset();
    }
  }, [posthog, user, currentOrg, isLoading, isUnauthenticated]);

  // Refresh session when tab becomes visible
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshSession();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [refreshSession]);

  // Create context value
  const contextValue: SessionContextValue = {
    data,
    user,
    currentOrg,
    memberships,
    isLoading,
    isError,
    error,
    isUnauthenticated,
    refreshSession,
  };

  return (
    <SessionContext.Provider value={contextValue}>
      {children}
    </SessionContext.Provider>
  );
};

// Back-compat: keep old hook name so existing imports keep working
export const useSessionCtx = useSessionContext;
