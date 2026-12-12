import axios, { AxiosError, type AxiosInstance } from "axios";
import { z } from "zod";
import { appConfig } from "@/lib/config";
import {
  formatZodIssues,
  type NormalizedApiError,
} from "@/types/contracts";

type TokenGetter = () => string | null;
type UnauthorizedHandler = () => void;
type ForbiddenHandler = (error: NormalizedApiError) => void;

let authTokenGetter: TokenGetter = () => null;
let unauthorizedHandler: UnauthorizedHandler | null = null;
let forbiddenHandler: ForbiddenHandler | null = null;

export function setAuthTokenGetter(getter: TokenGetter): void {
  authTokenGetter = getter;
}

export function registerUnauthorizedHandler(
  handler: UnauthorizedHandler | null,
): void {
  unauthorizedHandler = handler;
}

export function registerForbiddenHandler(
  handler: ForbiddenHandler | null,
): void {
  forbiddenHandler = handler;
}

export function isForbiddenError(error: unknown): error is NormalizedApiError {
  return isNormalizedApiError(error) && error.status === 403;
}

function statusToDefaultCode(status: number): string {
  switch (status) {
    case 400:
      return "BAD_REQUEST";
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 413:
      return "PAYLOAD_TOO_LARGE";
    case 415:
      return "UNSUPPORTED_FILE";
    case 422:
      return "VALIDATION_ERROR";
    case 503:
      return "SERVICE_UNAVAILABLE";
    default:
      return status >= 500 ? "INTERNAL_SERVER_ERROR" : "HTTP_ERROR";
  }
}

function isNormalizedApiError(value: unknown): value is NormalizedApiError {
  if (
    typeof value !== "object" ||
    value === null ||
    value instanceof Error ||
    axios.isAxiosError(value)
  ) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === "string" &&
    typeof candidate.message === "string" &&
    typeof candidate.status === "number"
  );
}

/**
 * Normalizes conflicting backend/plan error envelopes into a single `NormalizedApiError`:
 * 1. Phase 1 Plan p. 11 envelope: `{ error: { code, message } }`
 * 2. `docs/CONTRACTS.md` L78–83 envelope: `{ error_code, message, details?, timestamp? }`
 * 3. FastAPI standard HTTPException / validation envelope: `{ detail: string | { message } | Array<{ msg }> }` or `{ message: string }`
 * 4. Zod v4 schema error (`error.issues`) or network/timeout failure
 */
export function normalizeApiError(error: unknown): NormalizedApiError {
  if (isNormalizedApiError(error)) {
    return error;
  }

  if (error instanceof z.ZodError) {
    return {
      code: "VALIDATION_ERROR",
      message: formatZodIssues(error) || "Invalid payload structure.",
      status: 400,
    };
  }

  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<unknown>;
    const status = axiosErr.response?.status ?? 0;
    const data = axiosErr.response?.data;

    if (typeof data === "object" && data !== null) {
      const record = data as Record<string, unknown>;

      // Envelope A: `{ error: { code, message } }` (`Agentica_Phase1_Plan.pdf` p. 11)
      if (typeof record.error === "object" && record.error !== null) {
        const nested = record.error as Record<string, unknown>;
        if (
          typeof nested.code === "string" &&
          nested.code.trim().length > 0 &&
          typeof nested.message === "string" &&
          nested.message.trim().length > 0
        ) {
          return {
            code: nested.code,
            message: nested.message,
            status,
          };
        }
      }

      // Envelope B: `{ error_code, message }` (`docs/CONTRACTS.md` L78–83)
      if (
        typeof record.error_code === "string" &&
        record.error_code.trim().length > 0 &&
        typeof record.message === "string" &&
        record.message.trim().length > 0
      ) {
        return {
          code: record.error_code,
          message: record.message,
          status,
        };
      }

      // Envelope C: FastAPI `{ detail: string | { message: string } | Array<{ msg }> }`
      if (typeof record.detail === "string" && record.detail.trim().length > 0) {
        return {
          code: statusToDefaultCode(status),
          message: record.detail,
          status,
        };
      }
      if (typeof record.detail === "object" && record.detail !== null && !Array.isArray(record.detail)) {
        const detailObj = record.detail as Record<string, unknown>;
        if (
          typeof detailObj.message === "string" &&
          detailObj.message.trim().length > 0
        ) {
          return {
            code:
              typeof detailObj.code === "string" && detailObj.code.trim().length > 0
                ? detailObj.code
                : statusToDefaultCode(status),
            message: detailObj.message,
            status,
          };
        }
      }
      if (Array.isArray(record.detail) && record.detail.length > 0) {
        const messages = record.detail
          .map((item) =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as Record<string, unknown>).msg === "string"
              ? String((item as Record<string, unknown>).msg)
              : null,
          )
          .filter((msg): msg is string => Boolean(msg));
        if (messages.length > 0) {
          return {
            code: "VALIDATION_ERROR",
            message: messages.join("; "),
            status: status || 422,
          };
        }
      }

      // Envelope D: Plain `{ message: string }` without `error_code`
      if (
        typeof record.message === "string" &&
        record.message.trim().length > 0
      ) {
        return {
          code: statusToDefaultCode(status),
          message: record.message,
          status,
        };
      }
    }

    if (axiosErr.code === "ECONNABORTED") {
      return {
        code: "REQUEST_TIMEOUT",
        message: "The request timed out before the server responded.",
        status: 0,
      };
    }

    if (!axiosErr.response) {
      return {
        code: "NETWORK_ERROR",
        message:
          "Unable to reach the Agentica API server. Check your network connection.",
        status: 0,
      };
    }

    if (status === 403) {
      return {
        code: "FORBIDDEN",
        message: "Insufficient permissions to access this resource.",
        status: 403,
      };
    }

    return {
      code: statusToDefaultCode(status),
      message: axiosErr.message || `Request failed with status ${status}.`,
      status,
    };
  }

  if (error instanceof Error) {
    return {
      code: "UNKNOWN_ERROR",
      message: error.message || "An unexpected error occurred.",
      status: 0,
    };
  }

  return {
    code: "UNKNOWN_ERROR",
    message: "An unexpected error occurred.",
    status: 0,
  };
}

export const apiClient: AxiosInstance = axios.create({
  baseURL: appConfig.apiBaseUrl,
  headers: {
    Accept: "application/json",
  },
});

apiClient.interceptors.request.use((config) => {
  const token = authTokenGetter();
  if (token) {
    config.headers.set("Authorization", `Bearer ${token}`);
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    const normalized = normalizeApiError(error);
    if (axios.isAxiosError(error)) {
      const requestUrl = error.config?.url ?? "";
      const isLoginEndpoint = /\/auth\/login\/?$/i.test(requestUrl);
      if (error.response?.status === 401 && !isLoginEndpoint) {
        unauthorizedHandler?.();
      } else if (error.response?.status === 403 && !isLoginEndpoint) {
        // 403 Forbidden surfaces insufficient-permissions feedback WITHOUT clearing session
        forbiddenHandler?.(normalized);
      }
    }
    return Promise.reject(normalized);
  },
);
