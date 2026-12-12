import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { AuthContext, type AuthContextValue } from "@/context/auth-context";
import { appConfig } from "@/lib/config";
import {
  registerUnauthorizedHandler,
  setAuthTokenGetter,
} from "@/services/api";
import { loginUser } from "@/services/auth";
import {
  AuthUserSchema,
  type AuthUser,
  type LoginRequest,
} from "@/types/contracts";

export const AUTH_SESSION_STORAGE_KEY = "agentica.auth.session";

const StoredAuthSessionSchema = z.object({
  token: z.string().min(1),
  user: AuthUserSchema,
});

type StoredAuthSession = z.infer<typeof StoredAuthSessionSchema>;

function readStoredAuthSession(): StoredAuthSession | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = StoredAuthSessionSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      window.sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed.data;
  } catch {
    window.sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    return null;
  }
}

function writeStoredAuthSession(session: StoredAuthSession | null): void {
  if (typeof window === "undefined") {
    return;
  }
  if (!session) {
    window.sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    return;
  }
  window.sessionStorage.setItem(
    AUTH_SESSION_STORAGE_KEY,
    JSON.stringify(session),
  );
}

export interface AuthProviderProps {
  readonly children: ReactNode;
  readonly useMock?: boolean;
}

export function AuthProvider({
  children,
  useMock = appConfig.useMock,
}: AuthProviderProps) {
  const navigate = useNavigate();
  const [session, setSession] = useState<StoredAuthSession | null>(() =>
    readStoredAuthSession(),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setAuthTokenGetter(() => session?.token ?? readStoredAuthSession()?.token ?? null);
  }, [session]);

  const clearSessionAndRedirect = useCallback(() => {
    writeStoredAuthSession(null);
    setAuthTokenGetter(() => null);
    setSession(null);
    navigate("/login", { replace: true });
  }, [navigate]);

  useEffect(() => {
    registerUnauthorizedHandler(clearSessionAndRedirect);
    return () => {
      registerUnauthorizedHandler(null);
    };
  }, [clearSessionAndRedirect]);

  const login = useCallback(
    async (credentials: LoginRequest): Promise<AuthUser> => {
      setIsSubmitting(true);
      try {
        const response = await loginUser(credentials, useMock);
        const nextSession: StoredAuthSession = {
          token: response.access_token,
          user: response.user,
        };
        writeStoredAuthSession(nextSession);
        setAuthTokenGetter(() => nextSession.token);
        setSession(nextSession);
        return response.user;
      } finally {
        setIsSubmitting(false);
      }
    },
    [useMock],
  );

  const logout = useCallback(() => {
    clearSessionAndRedirect();
  }, [clearSessionAndRedirect]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      token: session?.token ?? null,
      isAuthenticated: Boolean(session?.token && session?.user),
      isSubmitting,
      login,
      logout,
    }),
    [session, isSubmitting, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

