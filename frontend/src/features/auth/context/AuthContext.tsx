'use client';

import React, { createContext, useContext } from 'react';

import { AuthResponse } from '../models';
import { useLogout } from '@/features/default/hooks';
import { useSession } from '@/features/default';

interface AuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: AuthResponse['user'] | null;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType>({
  isAuthenticated: false,
  isLoading: true,
  user: null,
  logout: () => {},
});

export const useAuth = () => useContext(AuthContext);

interface AuthProviderProps {
  children: React.ReactNode;
}

export const AuthProvider = ({ children }: AuthProviderProps) => {
  const { data, isLoading } = useSession();
  const { mutate: logoutMutation } = useLogout();

  const isAuthenticated = data?.authenticated ?? false;
  const user = data?.user ?? null;

  const logout = () => {
    logoutMutation();
  };

  const value = {
    isAuthenticated,
    isLoading,
    user,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
