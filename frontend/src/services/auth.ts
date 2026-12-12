import { appConfig } from "@/lib/config";
import { apiClient, normalizeApiError } from "@/services/api";
import { mockLogin } from "@/services/mocks";
import {
  LoginRequestSchema,
  LoginResponseSchema,
  type LoginRequest,
  type LoginResponse,
  type NormalizedApiError,
} from "@/types/contracts";

/**
 * Validates the server's login response.
 *
 * Trust model: user identity (`id`, `email`, `name`, `role`, `department`) is taken ONLY
 * from the server's authenticated `user` object. The access token is treated as an opaque
 * string; its payload is never decoded client-side because an unverified JWT payload is
 * not trusted identity. If the backend omits `user`, the login is rejected (no inference,
 * no extra endpoint is invented) and the gap is recorded in `docs/DECISIONS.md` §6.5.
 */
export function adaptLoginResponse(raw: unknown): LoginResponse {
  const parsed = LoginResponseSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  const error: NormalizedApiError = {
    code: "INVALID_LOGIN_RESPONSE",
    message:
      "The server did not return an authenticated user profile. Please contact your administrator.",
    status: 502,
  };
  throw error;
}

export async function loginUser(
  credentials: LoginRequest,
  useMock: boolean = appConfig.useMock,
): Promise<LoginResponse> {
  try {
    const validCredentials = LoginRequestSchema.parse(credentials);
    if (useMock) {
      return await mockLogin(validCredentials);
    }
    const response = await apiClient.post<unknown>(
      "/auth/login",
      validCredentials,
    );
    return adaptLoginResponse(response.data);
  } catch (error) {
    throw normalizeApiError(error);
  }
}
