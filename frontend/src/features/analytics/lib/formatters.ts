import { type UserRole } from "@/types/contracts";
import { type DepartmentKey } from "../schemas/common.schema";

const USD_EXACT_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const USD_COMPACT_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

const INT_FORMATTER = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

const DEPARTMENT_LABELS: Record<DepartmentKey, string> = {
  finance: "Finance",
  email: "Email",
  hr: "HR",
};

export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "Unavailable";
  const normalized = Object.is(value, -0) ? 0 : value;
  return USD_EXACT_FORMATTER.format(normalized);
}

export function formatSignedUsd(value: number): string {
  if (!Number.isFinite(value)) return "Unavailable";
  const normalized = Object.is(value, -0) ? 0 : value;
  if (normalized === 0) return USD_EXACT_FORMATTER.format(0);
  const absFormatted = USD_EXACT_FORMATTER.format(Math.abs(normalized));
  return normalized > 0 ? `+${absFormatted}` : `-${absFormatted}`;
}

export function formatCompactUsd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const normalized = Object.is(value, -0) ? 0 : value;
  // "$20.0K" reads like a rounding artefact next to "$20K"; drop a trailing .0
  // so whole thousands and millions stay short ("$20K", "$1.2M").
  return USD_COMPACT_FORMATTER.format(normalized).replace(/\.0(?=[KMB])/, "");
}

export function formatInt(value: number): string {
  if (!Number.isFinite(value)) return "Unavailable";
  return INT_FORMATTER.format(Math.round(value));
}

export function formatPct(value: number, fractionDigits = 2): string {
  if (!Number.isFinite(value)) return "Unavailable";
  const normalized = Object.is(value, -0) ? 0 : value;
  return `${normalized.toFixed(fractionDigits)}%`;
}

export function formatAdaptivePct(value: number, maxFractionDigits = 1): string {
  if (!Number.isFinite(value)) return "Unavailable";
  const normalized = Object.is(value, -0) ? 0 : value;
  if (Number.isInteger(normalized)) {
    return `${normalized.toFixed(0)}%`;
  }
  return `${normalized.toFixed(maxFractionDigits)}%`;
}

export function formatSignedPct(value: number, fractionDigits = 2): string {
  if (!Number.isFinite(value)) return "Unavailable";
  const normalized = Object.is(value, -0) ? 0 : value;
  const prefix = normalized > 0 ? "+" : "";
  return `${prefix}${normalized.toFixed(fractionDigits)}%`;
}

const UPPERCASE_CATEGORY_ACRONYMS = new Set(["hr", "it", "qa", "pr", "ai"]);

export function formatDepartmentLabel(department: DepartmentKey): string {
  return DEPARTMENT_LABELS[department];
}

export function formatCategoryDepartmentLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  const lower = trimmed.toLowerCase();
  if (UPPERCASE_CATEGORY_ACRONYMS.has(lower)) {
    return lower.toUpperCase();
  }
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function getAnalyticsTabElementId(
  idPrefix: string,
  key: "executive" | DepartmentKey,
): string {
  return `${idPrefix}-tab-${key}`;
}

export function getAnalyticsTabPanelElementId(
  idPrefix: string,
  key: "executive" | DepartmentKey,
): string {
  return `${idPrefix}-panel-${key}`;
}

/**
 * UX-only analytics tab visibility mapped to finalized P3 Backend Contract (`T16`) roles.
 * Client-side tab visibility is strictly UX ergonomics; real access enforcement belongs to the backend.
 */
export function getVisibleAnalyticsTabsForRole(
  role: UserRole,
): readonly ("executive" | DepartmentKey)[] {
  switch (role) {
    case "admin":
      return ["executive", "finance", "email", "hr"];
    case "finance":
      return ["executive", "finance", "email"];
    case "hr":
      return ["executive", "email", "hr"];
    case "employee":
    default:
      return ["executive"];
  }
}


