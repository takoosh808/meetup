import { useQueryClient } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, TOKEN_KEY, type User } from "./api";
import { stopCheckins } from "./checkin";

interface AuthValue {
  user: User | null;
  isLoading: boolean;
  signIn: (token: string, user: User) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    SecureStore.getItemAsync(TOKEN_KEY)
      .then((token) => (token ? api.me().then((res) => setUser(res.user)) : undefined))
      .catch(async (error) => {
        // Only a rejected token logs you out; a flaky network keeps the session.
        if (error instanceof ApiError && error.status === 401) await SecureStore.deleteItemAsync(TOKEN_KEY);
      })
      .finally(() => setIsLoading(false));
  }, []);

  const signIn = useCallback(async (token: string, next: User) => {
    await SecureStore.setItemAsync(TOKEN_KEY, token, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    setUser(next);
  }, []);

  const signOut = useCallback(async () => {
    await stopCheckins();
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    queryClient.clear();
    setUser(null);
  }, [queryClient]);

  const value = useMemo(() => ({ user, isLoading, signIn, signOut }), [user, isLoading, signIn, signOut]);
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth() {
  const value = use(AuthContext);
  if (!value) throw new Error("useAuth outside AuthProvider");
  return value;
}
