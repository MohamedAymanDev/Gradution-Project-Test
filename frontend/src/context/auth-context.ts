import { createContext, useContext } from "react";
import type { AuthUser, LoginRequest } from "@/types/contracts";

export interface AuthContextValue {
  readonly user: AuthUser | null;
  readonly token: string | null;
  readonly isAuthenticated: boolean;
  readonly isSubmitting: boolean;
  readonly login: (credentials: LoginRequest) => Promise<AuthUser>;
  readonly logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return context;
}
