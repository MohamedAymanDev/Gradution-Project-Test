/**
 * Centralized, strictly validated runtime configuration for the Agentica frontend.
 *
 * Safe defaults apply ONLY when an environment variable is unset (`undefined`).
 * Explicitly provided malformed values throw descriptive errors rather than silently
 * coercing or falling back to defaults.
 *
 * Ground-truth Plan references (`Agentica_Phase1_Plan.pdf`):
 * - `DEFAULT_USE_MOCK = false`: production container build runs with `VITE_USE_MOCK=false` (p. 34 / 43).
 * - `DEFAULT_API_URL = "/api"`: matches Docker `ARG VITE_API_URL=/api` (p. 34 / 43) and
 *   nginx `location /api/` reverse proxy (p. 35 / 43; `T21` p. 37 / 43).
 * - `DEFAULT_REVIEW_THRESHOLD = 0.7`: matches `.env.example` `REVIEW_THRESHOLD=0.7` (p. 14 / 43)
 *   and `supervisor.py` `REVIEW_THRESHOLD = 0.7` (p. 23 / 43).
 * - `DEFAULT_MAX_UPLOAD_MB = 20`: configurable frontend default bounded by the documented
 *   nginx `client_max_body_size 25m` ceiling (p. 35 / 43), not an assumed backend contract.
 */

export const DEFAULT_USE_MOCK = false;
export const DEFAULT_API_URL = "/api";
export const DEFAULT_REVIEW_THRESHOLD = 0.7;
export const DEFAULT_MAX_UPLOAD_MB = 20;

/** Documented Phase 1 nginx `client_max_body_size` hard ceiling (25 MB, Plan p. 35 / 43). */
export const MAX_SAFE_UPLOAD_MB = 25;

export interface AppConfig {
  readonly useMock: boolean;
  readonly apiBaseUrl: string;
  readonly reviewThreshold: number;
  readonly maxUploadMb: number;
}

export interface RawAppEnv {
  readonly VITE_USE_MOCK?: unknown;
  readonly VITE_API_URL?: unknown;
  readonly VITE_REVIEW_THRESHOLD?: unknown;
  readonly VITE_MAX_UPLOAD_MB?: unknown;
}

function parseStrictFiniteNumber(raw: unknown, varName: string): number {
  if (typeof raw !== "string" || raw.length === 0 || raw.trim() !== raw) {
    throw new Error(
      `Invalid ${varName}: received ${JSON.stringify(raw)}. Expected a finite numeric string without leading/trailing whitespace.`,
    );
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(
      `Invalid ${varName}: received "${raw}". Expected a finite number.`,
    );
  }
  return parsed;
}

function parseUseMock(raw: unknown): boolean {
  if (raw === undefined) {
    return DEFAULT_USE_MOCK;
  }
  if (raw === "true") {
    return true;
  }
  if (raw === "false") {
    return false;
  }
  throw new Error(
    `Invalid VITE_USE_MOCK: received ${JSON.stringify(raw)}. Expected the exact string "true" or "false".`,
  );
}

export function parseApiBaseUrl(raw: unknown): string {
  if (raw === undefined) {
    return DEFAULT_API_URL;
  }
  if (
    typeof raw !== "string" ||
    raw.length === 0 ||
    raw.trim() !== raw ||
    /\s/.test(raw)
  ) {
    throw new Error(
      `Invalid VITE_API_URL: received ${JSON.stringify(raw)}. Expected an absolute HTTP(S) URL or a root-relative path starting with a single "/" (e.g. "/api").`,
    );
  }

  // Branch 1: Root-relative path starting with a single "/"
  if (raw.startsWith("/")) {
    if (raw.startsWith("//") || raw.includes("\\") || /[?#]/.test(raw)) {
      throw new Error(
        `Invalid VITE_API_URL: "${raw}" is not a valid root-relative path. Protocol-relative "//" URLs, backslashes, queries, and hashes are prohibited.`,
      );
    }
    return raw === "/" ? "/" : raw.replace(/\/+$/, "");
  }

  // Branch 2: Absolute HTTP or HTTPS URL
  if (!/^https?:\/\/[^/\\\s]+/i.test(raw)) {
    throw new Error(
      `Invalid VITE_API_URL: "${raw}" is not a valid HTTP(S) URL or root-relative "/..." path.`,
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(raw);
  } catch {
    throw new Error(
      `Invalid VITE_API_URL: "${raw}" could not be parsed as a valid URL.`,
    );
  }

  if (
    (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") ||
    !parsedUrl.host ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw new Error(
      `Invalid VITE_API_URL: "${raw}" must use "http:" or "https:" with a valid host and no credentials, query, or hash.`,
    );
  }

  return raw.replace(/\/+$/, "");
}

function parseReviewThreshold(raw: unknown): number {
  if (raw === undefined) {
    return DEFAULT_REVIEW_THRESHOLD;
  }
  const num = parseStrictFiniteNumber(raw, "VITE_REVIEW_THRESHOLD");
  if (num < 0 || num > 1) {
    throw new Error(
      `Invalid VITE_REVIEW_THRESHOLD: received ${num}. Expected a finite number between 0 and 1, inclusive.`,
    );
  }
  return num;
}

function parseMaxUploadMb(raw: unknown): number {
  if (raw === undefined) {
    return DEFAULT_MAX_UPLOAD_MB;
  }
  const num = parseStrictFiniteNumber(raw, "VITE_MAX_UPLOAD_MB");
  if (num <= 0 || num > MAX_SAFE_UPLOAD_MB) {
    throw new Error(
      `Invalid VITE_MAX_UPLOAD_MB: received ${num}. Expected a positive finite number in the safe range (0, ${MAX_SAFE_UPLOAD_MB}] MB.`,
    );
  }
  return num;
}

export function parseAppConfig(env: RawAppEnv): AppConfig {
  return Object.freeze({
    useMock: parseUseMock(env.VITE_USE_MOCK),
    apiBaseUrl: parseApiBaseUrl(env.VITE_API_URL),
    reviewThreshold: parseReviewThreshold(env.VITE_REVIEW_THRESHOLD),
    maxUploadMb: parseMaxUploadMb(env.VITE_MAX_UPLOAD_MB),
  });
}

export const appConfig: AppConfig = parseAppConfig(import.meta.env);

let hasWarnedMockStartup = false;

/**
 * Emits a startup console warning at most once per application lifecycle when mock mode is active.
 */
export function warnMockModeOnce(useMock: boolean = appConfig.useMock): void {
  if (useMock && !hasWarnedMockStartup) {
    hasWarnedMockStartup = true;
    console.warn(
      "[Agentica] Mock data mode is enabled (VITE_USE_MOCK=true). Simulated responses are active.",
    );
  }
}
