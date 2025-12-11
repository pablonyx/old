'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type { SessionResponse } from '@/generated';
import { buildUrl } from './utils';



/**
 * Default empty session response
 */
const emptySession: SessionResponse = {
  user: {
    id: 0,
    email: '',
    first_name: null,
    last_name: null,
    profile_picture_url: null,
    default_org_id: null,
    role: null
  },
  current_org: null,
  memberships: []
};

/**
 * Fetches user session data from the server
 * Used for initial hydration in server components
 */
export async function getCurrentUserServer(): Promise<SessionResponse> {
  try {
    // Fetch current session using the API, forwarding all cookies
    const url = buildUrl('/session');
    const response = await fetch(url, {
      credentials: 'include',
      next: { revalidate: 0 },
      headers: {
        'Content-Type': 'application/json',
        cookie: (await cookies())
          .getAll()
          .map(cookie => `${cookie.name}=${cookie.value}`)
          .join('; '),
      },
      cache: 'no-store' // Important to not cache this request
    });

    if (!response.ok) {
      // If auth failed, return empty session
      if (response.status === 401) {
        // window.location.href cannot be used in server components
        // Just return the empty session - client side can handle redirect
        return emptySession;
      }

      console.error(`API error (${response.status}): ${response.statusText}`);
      return emptySession;
    }

    // Parse and return session data
    const data = await response.json();
    return data as SessionResponse;
  } catch (error) {
    console.error('Error fetching session server-side:', error);
    // Return empty session on error
    return emptySession;
  }
}

/**
 * Fetches test data server-side
 */
export async function getTestServer(testSlug: string) {
  try {
    const url = buildUrl(`/api/v1/tests/${testSlug}`);
    const response = await fetch(url, {
      credentials: 'include',
      next: { revalidate: 0 },
      headers: {
        'Content-Type': 'application/json',
        cookie: (await cookies())
          .getAll()
          .map(cookie => `${cookie.name}=${cookie.value}`)
          .join('; '),
      },
      cache: 'no-store'
    });

    if (!response.ok) {
      console.error(`Failed to fetch test: ${response.status}`);
      return null;
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error fetching test server-side:', error);
    return null;
  }
}

/**
 * Fetches draft steps server-side
 */
export async function getDraftStepsServer(testSlug: string) {
  try {
    const url = buildUrl(`/api/v1/tests/${testSlug}/draft`);
    const response = await fetch(url, {
      credentials: 'include',
      next: { revalidate: 0 },
      headers: {
        'Content-Type': 'application/json',
        cookie: (await cookies())
          .getAll()
          .map(cookie => `${cookie.name}=${cookie.value}`)
          .join('; '),
      },
      cache: 'no-store'
    });

    if (!response.ok) {
      // If no draft exists, return empty array
      if (response.status === 404) {
        return [];
      }
      console.error(`Failed to fetch draft steps: ${response.status}`);
      return [];
    }

    const data = await response.json();
    const steps = data.steps || [];

    // Normalize timestamps and ensure proper format
    return steps.map((step: any) => ({
      ...step,
      timestamp: new Date(step.timestamp || Date.now())
    }));
  } catch (error) {
    console.error('Error fetching draft steps server-side:', error);
    return [];
  }
}

/**
 * Fetches auth steps server-side
 */
export async function getAuthStepsServer(testSlug: string) {
  try {
    const url = buildUrl(`/api/v1/tests/${testSlug}/auth-steps`);
    const response = await fetch(url, {
      credentials: 'include',
      next: { revalidate: 0 },
      headers: {
        'Content-Type': 'application/json',
        cookie: (await cookies())
          .getAll()
          .map(cookie => `${cookie.name}=${cookie.value}`)
          .join('; '),
      },
      cache: 'no-store'
    });

    if (!response.ok) {
      // If no auth steps exist, return empty object with empty array
      if (response.status === 404) {
        return { steps: [], authModule: null };
      }
      console.error(`Failed to fetch auth steps: ${response.status}`);
      return { steps: [], authModule: null };
    }

    const data = await response.json();

    // Handle both old format (array) and new format (object with steps and auth_module)
    let authSteps = [];
    let authModule = null;

    if (Array.isArray(data)) {
      // Old format - just an array of steps
      authSteps = data;
    } else if (data && typeof data === 'object') {
      // New format - object with steps and auth_module
      authSteps = data.steps || [];
      authModule = data.auth_module || null;
    }

    // Convert auth steps to StepDraft format
    const formattedSteps = authSteps.map((step: any) => ({
      type: step.type,
      payload: step.payload,
      timestamp: new Date(step.timestamp || Date.now())
    }));

    return { steps: formattedSteps, authModule };
  } catch (error) {
    console.error('Error fetching auth steps server-side:', error);
    return { steps: [], authModule: null };
  }
}

/**
 * Revalidates paths related to user session
 * Used when session changes like organization switching occur
 */
export async function revalidateUserSession() {
  // Revalidate user-related paths
  revalidatePath('/');
  revalidatePath('/dashboard');
  revalidatePath('/settings');
  // Add any other paths that depend on user session
}
