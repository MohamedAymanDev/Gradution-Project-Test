import { z } from "zod";
import {
  LoginRequestSchema,
  type LoginRequest,
  type NormalizedApiError,
} from "@/types/contracts";

export const DEFAULT_POST_LOGIN_REDIRECT = "/dashboard";

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Form validation schema built on top of `LoginRequestSchema`.
 * Distinguishes empty email ("Email is required.") from malformed email
 * ("Enter a valid email address."), trims email before submission, and pipes
 * through the authoritative `LoginRequestSchema` contract.
 */
export const LoginFormSchema = z
  .object({
    email: z
      .string()
      .trim()
      .pipe(z.string().min(1, "Email is required."))
      .pipe(z.email("Enter a valid email address.")),
    password: LoginRequestSchema.shape.password,
  })
  .pipe(LoginRequestSchema);

export type LoginFormValues = LoginRequest;

/**
 * Validates that a candidate post-login redirect target is an internal
 * single-slash route and cannot cause open redirects or `/login` loops.
 */
export function isSafeRedirect(path: unknown): path is string {
  if (typeof path !== "string") {
    return false;
  }

  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    hasControlCharacter(path)
  ) {
    return false;
  }

  if (
    path === "/login" ||
    path.startsWith("/login/") ||
    path.startsWith("/login?") ||
    path.startsWith("/login#")
  ) {
    return false;
  }

  return true;
}

/**
 * Extracts a validated internal redirect path from React Router `location.state`,
 * defaulting safely to `/dashboard`.
 */
export function resolveRedirectTarget(locationState: unknown): string {
  if (typeof locationState !== "object" || locationState === null) {
    return DEFAULT_POST_LOGIN_REDIRECT;
  }

  const from = (locationState as { readonly from?: unknown }).from;
  return isSafeRedirect(from) ? from : DEFAULT_POST_LOGIN_REDIRECT;
}

export const LOGIN_ERROR_MESSAGES = {
  INVALID_CREDENTIALS: "Invalid email or password. Please try again.",
  NETWORK_FAILURE: "Unable to connect to the server. Please try again.",
  SERVER_ERROR: "A server error occurred. Please try again later.",
  UNEXPECTED_ERROR: "An unexpected error occurred. Please try again.",
} as const;

/**
 * Maps a `NormalizedApiError` (or unknown thrown value) to a stable,
 * non-enumerating user-facing authentication error message. Raw backend
 * messages are never exposed.
 */
export function mapLoginErrorToMessage(error: unknown): string {
  if (typeof error !== "object" || error === null) {
    return LOGIN_ERROR_MESSAGES.UNEXPECTED_ERROR;
  }

  const candidate = error as Partial<NormalizedApiError>;
  const status = typeof candidate.status === "number" ? candidate.status : -1;
  const code = typeof candidate.code === "string" ? candidate.code : "";

  if (status === 400 || status === 401 || status === 403) {
    return LOGIN_ERROR_MESSAGES.INVALID_CREDENTIALS;
  }

  if (
    code === "NETWORK_ERROR" ||
    code === "REQUEST_TIMEOUT" ||
    code === "ERR_NETWORK" ||
    code === "ECONNABORTED"
  ) {
    return LOGIN_ERROR_MESSAGES.NETWORK_FAILURE;
  }

  if (status >= 500) {
    return LOGIN_ERROR_MESSAGES.SERVER_ERROR;
  }

  return LOGIN_ERROR_MESSAGES.UNEXPECTED_ERROR;
}
