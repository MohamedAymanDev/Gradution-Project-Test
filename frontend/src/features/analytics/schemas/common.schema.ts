import { z } from "zod";

/**
 * Unified Phase 1 static public asset classification ceiling (`2` = L1–L2 only).
 *
 * Governance boundary: L3/L4 exclusion is enforced at build/publication time before
 * static snapshots are written to `public/data/`. Client-side Zod validation enforces
 * runtime contract integrity and detects schema/metadata drift in fetched payloads;
 * it does not act as access control for already-published static files.
 */
export const STATIC_PUBLIC_CLASSIFICATION_CEILING = 2 as const;

export const InputManifestEntrySchema = z.strictObject({
  fileName: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  inputSchemaVersion: z.string().min(1),
});

export type InputManifestEntry = z.infer<typeof InputManifestEntrySchema>;

export const InsightCatalogEntrySchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  level: z.string().min(1),
  presentation_target: z.enum(["Dashboard", "AI", "Both"]),
  implementation_phase: z.enum(["Phase 1", "Phase 2"]),
  data_readiness: z.enum(["Ready", "Partial", "Blocked", "Unavailable"]),
  definition_status: z.string().min(1),
  validation_status: z.string().min(1),
  calculation_method: z.string().min(1),
  limitations: z.string().min(1),
  evidence_source: z.string().min(1),
});

export type InsightCatalogEntry = z.infer<typeof InsightCatalogEntrySchema>;

export const PublicPolicyDocL1ToL2Schema = z.strictObject({
  fileName: z.string().min(1),
  title: z.string().min(1),
  classificationLevel: z.union([z.literal(1), z.literal(2)]),
  documentType: z.enum(["policy", "procedure", "handbook"]),
  effectiveDate: z.string(),
});

export type PublicPolicyDocL1ToL2 = z.infer<typeof PublicPolicyDocL1ToL2Schema>;

/**
 * Discriminated Union for independent per-module loading.
 * Guarantees a single department failure never collapses into 0 or breaks sibling modules.
 */
export type AnalyticsResult<T> =
  | { readonly status: "ready"; readonly data: T }
  | { readonly status: "error"; readonly message: string };

export type DepartmentKey = "finance" | "email" | "hr";
