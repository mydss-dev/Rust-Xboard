import { createContext, useContext, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { SubscribeInfo, UserInfo } from '@/lib/api/types';
import { login as loginRequest, logout as logoutRequest, type LoginInput } from '@/lib/api/services/auth';
import { getSubscribeInfo, getUserInfo } from '@/lib/api/services/user';
import { tokenStorage } from '@/lib/storage';

export const accountKeys = { user: ['account', 'user'] as const, subscribe: ['account', 'subscribe'] as const };
type AuthContextValue = {
  token: string | null; user: UserInfo | null; subscribe: SubscribeInfo | null;
  hydrated: boolean; accountError: boolean; refreshAccount: () => Promise<void>;
  login: (values: LoginInput) => Promise<void>; logout: () => void;
};
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(tokenStorage.get());
  const user = useQuery({ queryKey: accountKeys.user, queryFn: getUserInfo, enabled: !!token, staleTime: 60_000 });
  const subscribe = useQuery({ queryKey: accountKeys.subscribe, queryFn: getSubscribeInfo, enabled: !!token, staleTime: 60_000 });
  async function refreshAccount() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: accountKeys.user }),
      queryClient.invalidateQueries({ queryKey: accountKeys.subscribe }),
    ]);
  }
  return <AuthContext.Provider value={{
    token, user: token ? user.data ?? null : null, subscribe: token ? subscribe.data ?? null : null,
    hydrated: !token || (!user.isPending && !subscribe.isPending),
    accountError: !!token && (user.isError || subscribe.isError), refreshAccount,
    async login(values) {
      const response = await loginRequest(values);
      queryClient.clear();
      setToken(('auth_data' in response ? response.auth_data : tokenStorage.get()) ?? null);
      await Promise.all([
        queryClient.fetchQuery({ queryKey: accountKeys.user, queryFn: getUserInfo }),
        queryClient.fetchQuery({ queryKey: accountKeys.subscribe, queryFn: getSubscribeInfo }),
      ]);
    },
    logout() {
      void logoutRequest();
      setToken(null);
      queryClient.clear();
      toast.success('已退出登录');
    },
  }}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
