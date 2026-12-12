import {
  type DepartmentKey,
  type InsightCatalogEntry,
} from "../schemas/common.schema";

export type EvidenceReadiness = InsightCatalogEntry["data_readiness"];
export type EvidencePresentationTarget =
  InsightCatalogEntry["presentation_target"];

export type EvidenceValueType =
  | "actual"
  | "reported_signal"
  | "estimated"
  | "simulated"
  | "unavailable";

export type EvidenceScope =
  | {
      readonly kind: "full_snapshot";
      readonly label: string;
    }
  | {
      readonly kind: "filtered_slice";
      readonly label: string;
      readonly filters: Readonly<Record<string, string | number>>;
    };

export interface MetricEvidence {
  readonly id: string;
  readonly name: string;
  readonly department: DepartmentKey;
  readonly summaryValue: string | null;
  readonly valueType: EvidenceValueType;
  readonly scope: EvidenceScope;
  readonly calculationMethod: string;
  readonly evidenceSource: string;
  readonly limitations: string;
  readonly readiness: EvidenceReadiness;
  readonly presentationTarget: EvidencePresentationTarget;
  readonly implementationPhase: InsightCatalogEntry["implementation_phase"];
}

export interface MetricEvidenceOverride {
  readonly summaryValue?: string | null;
  readonly valueType?: EvidenceValueType;
  readonly scope?: EvidenceScope;
}

/**
 * Conservative default: only Phase 1 entries whose readiness is Ready or Partial
 * default to "actual"; non-Phase-1, Blocked, or Unavailable entries default to
 * "unavailable". Department selectors must explicitly override estimates,
 * simulations, and email-reported signals.
 */
export function defaultValueTypeForEntry(
  entry: InsightCatalogEntry,
): EvidenceValueType {
  const isAvailableReadiness =
    entry.data_readiness === "Ready" || entry.data_readiness === "Partial";
  if (entry.implementation_phase !== "Phase 1" || !isAvailableReadiness) {
    return "unavailable";
  }
  return "actual";
}

export function buildMetricEvidenceFromCatalog(
  entries: readonly InsightCatalogEntry[],
  department: DepartmentKey,
  id: string,
  defaultScope: EvidenceScope,
  override?: MetricEvidenceOverride,
): MetricEvidence | null {
  const match = entries.find((entry) => entry.id === id);
  if (!match) return null;

  return {
    id: match.id,
    name: match.name,
    department,
    summaryValue: override?.summaryValue ?? null,
    valueType: override?.valueType ?? defaultValueTypeForEntry(match),
    scope: override?.scope ?? defaultScope,
    calculationMethod: match.calculation_method,
    evidenceSource: match.evidence_source,
    limitations: match.limitations,
    readiness: match.data_readiness,
    presentationTarget: match.presentation_target,
    implementationPhase: match.implementation_phase,
  };
}

export function buildEvidenceMapFromCatalog(
  entries: readonly InsightCatalogEntry[],
  department: DepartmentKey,
  defaultScope: EvidenceScope,
  overrides?: Readonly<Record<string, MetricEvidenceOverride>>,
): Readonly<Record<string, MetricEvidence>> {
  const map: Record<string, MetricEvidence> = {};
  for (const entry of entries) {
    const override = overrides?.[entry.id];
    map[entry.id] = {
      id: entry.id,
      name: entry.name,
      department,
      summaryValue: override?.summaryValue ?? null,
      valueType: override?.valueType ?? defaultValueTypeForEntry(entry),
      scope: override?.scope ?? defaultScope,
      calculationMethod: entry.calculation_method,
      evidenceSource: entry.evidence_source,
      limitations: entry.limitations,
      readiness: entry.data_readiness,
      presentationTarget: entry.presentation_target,
      implementationPhase: entry.implementation_phase,
    };
  }
  return map;
}