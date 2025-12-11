import { makeClient } from '@/shared/api/client';
import { DefaultApi } from '@/generated';

const sdk = makeClient(DefaultApi);

// Session management
export const getSession = () =>
  sdk.getSessionSessionGet({});

export const getMe = () =>
  sdk.getMeMeGet({});

export const login = (cliCallback?: string) =>
  sdk.loginHostedLoginHostedGet({ cliCallback });

export const logout = () =>
  sdk.logoutLogoutGet({});

export const healthCheck = () =>
  sdk.healthHealthGet();

// Dashboard endpoint
export const getDashboard = () =>
  sdk.dashboardDashboardGet({});

export { sdk as _sdk }; // Export for advanced usage
