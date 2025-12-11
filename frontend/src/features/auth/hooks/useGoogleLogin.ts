import { useCallback } from 'react';
import { googleLogin } from '../api';

export const useGoogleLogin = () => {
  const handleGoogleLogin = useCallback(() => {
    googleLogin();
  }, []);

  return {
    googleLogin: handleGoogleLogin,
  };
};
