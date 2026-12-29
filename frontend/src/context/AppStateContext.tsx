import React, { createContext, useContext, useState } from 'react';
import authLoginJson from '@mock-data/auth-login.json';
import type { UserProfile } from '@contracts/types';
import { getAuthToken, setAuthToken, IS_MOCK_MODE } from '@/api/client';

export type ScreenPreviewMode = 'normal' | 'loading' | 'empty' | 'error' | 'low_quality';

type UserRole = UserProfile['role'];

interface AppStateContextValue {
  isAuthenticated: boolean;
  loginWithToken: (token: string) => void;
  logout: () => void;
  previewMode: ScreenPreviewMode;
  setPreviewMode: (mode: ScreenPreviewMode) => void;
  activeRole: UserRole;
  setActiveRole: (role: UserRole) => void;
  isMockMode: boolean;
  pendingAgentPrompt: { id: number; prompt: string } | null;
  triggerAiAgent: (prompt: string) => void;
  clearPendingAgentPrompt: () => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [token, setTokenState] = useState<string | null>(() => {
    const existing = getAuthToken();
    if (existing) return existing;
    const demoToken = authLoginJson.access_token || 'demo_bizlytics_kerala_token';
    setAuthToken(demoToken);
    return demoToken;
  });
  const [previewMode, setPreviewMode] = useState<ScreenPreviewMode>('normal');
  const [activeRole, setActiveRole] = useState<UserRole>('owner');
  const [pendingAgentPrompt, setPendingAgentPrompt] = useState<{ id: number; prompt: string } | null>(null);

  const loginWithToken = (nextToken: string) => {
    setAuthToken(nextToken);
    setTokenState(nextToken);
  };

  const logout = () => {
    setAuthToken(null);
    setTokenState(null);
  };

  const triggerAiAgent = (prompt: string) => {
    setPendingAgentPrompt({ id: Date.now(), prompt });
  };

  const clearPendingAgentPrompt = () => {
    setPendingAgentPrompt(null);
  };

  return (
    <AppStateContext.Provider
      value={{
        isAuthenticated: Boolean(token),
        loginWithToken,
        logout,
        previewMode,
        setPreviewMode,
        activeRole,
        setActiveRole,
        isMockMode: IS_MOCK_MODE,
        pendingAgentPrompt,
        triggerAiAgent,
        clearPendingAgentPrompt,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used inside AppStateProvider');
  }
  return ctx;
}
