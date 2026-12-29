import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { AxiosError } from 'axios';
import { useQueryClient } from '@tanstack/react-query';
import { authApi, type AuthUser } from '../api/auth-api';
import { refreshSession, setAccessToken } from '../api/client';

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  serverDown: boolean; // ao abrir, o servidor não respondeu: ainda não se sabe se há sessão
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: AuthUser) => void; // depois de editar o próprio perfil
  aiEnabled: boolean; // sem IA configurada no Painel, a interface não mostra nada dela
  setAiEnabled: (enabled: boolean) => void; // depois de mudar as definições no Painel
}

export const SERVER_DOWN = 'O servidor não responde. A tentar outra vez…';
const RETRY_MS = 2000;

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [serverDown, setServerDown] = useState(false);

  const setAuth = useCallback((token: string, authUser: AuthUser, ai: boolean) => {
    setAccessToken(token);
    setUser(authUser);
    setAiEnabled(ai);
  }, []);

  // Refresh tokens are single-use (rotated server-side). React StrictMode double-invokes
  // this effect in dev, which would fire two concurrent refreshes and race the rotation,
  // killing the session on reload. Guard so the boot refresh runs exactly once.
  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    const resume = () => refreshSession(authApi.refresh)
      .then(({ data }) => { setAuth(data.accessToken, data.user, data.ai); setIsLoading(false); })
      .catch((e: AxiosError) => {
        const status = e.response?.status;
        if (status && status < 500) { setIsLoading(false); return; } // o servidor respondeu: não há sessão
        setServerDown(true); // a reiniciar ou sem rede: pedir o login aqui fazia sair quem tem sessão
        setTimeout(resume, RETRY_MS);
      });
    void resume();
  }, [setAuth]);

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await authApi.login(email, password);
    setAuth(data.accessToken, data.user, data.ai);
  }, [setAuth]);

  const logout = useCallback(async () => {
    try { await authApi.logout(); } catch { /* ignore */ }
    setAccessToken(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ user, isLoading, serverDown, login, logout, setUser, aiEnabled, setAiEnabled }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
