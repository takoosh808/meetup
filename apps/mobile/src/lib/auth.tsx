import { useQueryClient } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import { router } from "expo-router";
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, setUnauthorizedHandler, TOKEN_KEY, type User } from "./api";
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

  const signOut = useCallback(async () => {
    await stopCheckins().catch(() => undefined);
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    setUser(null);
    // Drop personal data (going, hosting, friends); the map refetches as a guest.
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(() => void signOut());
    SecureStore.getItemAsync(TOKEN_KEY)
      .then((token) => (token ? api.me().then((res) => setUser(res.user)) : undefined))
      .catch(async (error) => {
        // Only a rejected token signs you out; a flaky network keeps the session.
        if (error instanceof ApiError && error.status === 401) await SecureStore.deleteItemAsync(TOKEN_KEY);
      })
      .finally(() => setIsLoading(false));
  }, [signOut]);

  const signIn = useCallback(async (token: string, next: User) => {
    // AFTER_FIRST_UNLOCK so the background check-in task can read it with the phone locked.
    await SecureStore.setItemAsync(TOKEN_KEY, token, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    setUser(next);
    // Guest answers lack "am I going" and "my groups"; fetch them again as you.
    await queryClient.invalidateQueries();
  }, [queryClient]);

  const value = useMemo(() => ({ user, isLoading, signIn, signOut }), [user, isLoading, signIn, signOut]);
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth() {
  const value = use(AuthContext);
  if (!value) throw new Error("useAuth outside AuthProvider");
  return value;
}

// Wraps an action that needs an account: runs it when signed in, otherwise opens sign-in.
export function useRequireUser() {
  const { user } = useAuth();
  return useCallback(<A extends unknown[]>(action: (...args: A) => void) => (...args: A) => {
    if (user) action(...args);
    else router.push("/sign-in");
  }, [user]);
}
