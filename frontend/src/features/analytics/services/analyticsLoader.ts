import { type ZodType } from "zod";
import {
  STATIC_PUBLIC_CLASSIFICATION_CEILING,
  type AnalyticsResult,
} from "../schemas/common.schema";
import {
  EmailAnalyticsSchema,
  type EmailAnalyticsSnapshot,
} from "../schemas/email.schema";
import {
  FinanceAnalyticsSchema,
  type FinanceAnalyticsSnapshot,
} from "../schemas/finance.schema";
import {
  HrAnalyticsSchema,
  type HrAnalyticsSnapshot,
} from "../schemas/hr.schema";

export interface AnalyticsBundle {
  readonly finance: AnalyticsResult<FinanceAnalyticsSnapshot>;
  readonly email: AnalyticsResult<EmailAnalyticsSnapshot>;
  readonly hr: AnalyticsResult<HrAnalyticsSnapshot>;
}

export interface LoadAnalyticsOptions {
  readonly baseUrl?: string;
  readonly fetchFn?: typeof fetch;
  readonly signal?: AbortSignal;
}

const DEFAULT_BASE_URL = "/data";

/**
 * Safe, user-facing error messages that never expose internal file paths,
 * stack traces, or schema internals.
 *
 * Note: Build-time snapshot builders enforce L1–L2 publication filtering before
 * files reach `public/data/`. Runtime validation here detects contract or
 * metadata regressions in fetched payloads; it is not an access-control layer.
 */
function safeErrorMessage(departmentLabel: string, reason: "network" | "contract"): string {
  if (reason === "network") {
    return `${departmentLabel} analytics snapshot is currently unavailable.`;
  }
  return `${departmentLabel} analytics snapshot failed Phase 1 runtime contract validation.`;
}

interface SnapshotWithCeilingMetadata {
  readonly buildMetadata: {
    readonly staticPublicAssetClassificationCeiling: number;
  };
}

function hasExpectedPublicCeiling(snapshot: SnapshotWithCeilingMetadata): boolean {
  return (
    snapshot.buildMetadata.staticPublicAssetClassificationCeiling ===
    STATIC_PUBLIC_CLASSIFICATION_CEILING
  );
}

async function fetchAndValidate<T extends SnapshotWithCeilingMetadata>(
  url: string,
  schema: ZodType<T>,
  departmentLabel: string,
  fetchFn: typeof fetch,
  signal?: AbortSignal,
): Promise<AnalyticsResult<T>> {
  let rawJson: unknown;
  try {
    const response = await fetchFn(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
    if (!response.ok) {
      return {
        status: "error",
        message: safeErrorMessage(departmentLabel, "network"),
      };
    }
    rawJson = await response.json();
  } catch {
    return {
      status: "error",
      message: safeErrorMessage(departmentLabel, "network"),
    };
  }

  // Defense-in-depth ceiling check alongside strict Zod contract parsing
  if (
    typeof rawJson === "object" &&
    rawJson !== null &&
    typeof (rawJson as Record<string, unknown>).buildMetadata === "object" &&
    (rawJson as Record<string, unknown>).buildMetadata !== null &&
    ((rawJson as { buildMetadata: Record<string, unknown> }).buildMetadata
      .staticPublicAssetClassificationCeiling !==
      STATIC_PUBLIC_CLASSIFICATION_CEILING)
  ) {
    return {
      status: "error",
      message: safeErrorMessage(departmentLabel, "contract"),
    };
  }

  const parsed = schema.safeParse(rawJson);
  if (!parsed.success || !hasExpectedPublicCeiling(parsed.data)) {
    return {
      status: "error",
      message: safeErrorMessage(departmentLabel, "contract"),
    };
  }

  return {
    status: "ready",
    data: parsed.data,
  };
}

/**
 * Loads all three Phase 1 department snapshots independently using Promise.allSettled.
 * A failure in one module (e.g., HR) NEVER prevents Finance or Email from rendering.
 */
export async function loadAllAnalyticsSnapshots(
  options: LoadAnalyticsOptions = {},
): Promise<AnalyticsBundle> {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  const fetchFn = options.fetchFn ?? globalThis.fetch;

  const [financeSettled, emailSettled, hrSettled] = await Promise.allSettled([
    fetchAndValidate(
      `${baseUrl}/finance-analytics.json`,
      FinanceAnalyticsSchema,
      "Finance",
      fetchFn,
      options.signal,
    ),
    fetchAndValidate(
      `${baseUrl}/email-analytics.json`,
      EmailAnalyticsSchema,
      "Email",
      fetchFn,
      options.signal,
    ),
    fetchAndValidate(
      `${baseUrl}/hr-analytics.json`,
      HrAnalyticsSchema,
      "HR",
      fetchFn,
      options.signal,
    ),
  ]);

  return {
    finance:
      financeSettled.status === "fulfilled"
        ? financeSettled.value
        : { status: "error", message: safeErrorMessage("Finance", "network") },
    email:
      emailSettled.status === "fulfilled"
        ? emailSettled.value
        : { status: "error", message: safeErrorMessage("Email", "network") },
    hr:
      hrSettled.status === "fulfilled"
        ? hrSettled.value
        : { status: "error", message: safeErrorMessage("HR", "network") },
  };
}
