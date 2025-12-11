import { makeClient } from '@/shared/api/client';
import { AuthCustomApi } from '@/generated';

const authApi = makeClient(AuthCustomApi);

// Google OAuth login
export const googleLogin = () => {
  // This will redirect to Google OAuth, so we handle it differently
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
  window.location.href = `${apiUrl}/api/v1/auth/google`;
};

// Magic Auth (passwordless email login)
export const magicAuthApiV1AuthMagicGet = () => {
  window.location.href = "/api/v1/auth/magic";
};

export { authApi as _authApi }; // Export for advanced usage
