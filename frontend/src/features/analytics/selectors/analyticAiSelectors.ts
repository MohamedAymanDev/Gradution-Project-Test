import {
  type AnalyticsResult,
  type DepartmentKey,
  type InsightCatalogEntry,
} from "../schemas/common.schema";
import { type EmailAnalyticsSnapshot } from "../schemas/email.schema";
import { type FinanceAnalyticsSnapshot } from "../schemas/finance.schema";
import { type HrAnalyticsSnapshot } from "../schemas/hr.schema";
import { type AnalyticsBundle } from "../services/analyticsLoader";
import {
  roundHalfUp2,
  selectEmlV01Benchmark,
  type EmlV01BenchmarkCard,
} from "./executiveSelectors";

export { roundHalfUp2 };

/**
 * Expected Phase 1 AI insight IDs used strictly for catalog-integrity verification
 * and testing — NEVER as the source of card content or metadata.
 */
export const EXPECTED_PHASE1_AI_IDS = {
  finance: ["FIN-A09", "FIN-A12", "FIN-V13"] as const,
  email: ["EML-S03", "EML-A06", "EML-A07", "EML-V01"] as const,
  hr: ["HR-S04", "HR-A04", "HR-A06", "HR-A07"] as const,
} as const;

/**
 * Expected Phase 2 Blocked AI insight IDs used strictly for catalog-integrity verification.
 */
export const EXPECTED_PHASE2_BLOCKED_AI_IDS = {
  finance: ["FIN-V01"] as const,
  email: ["EML-V06A", "EML-V06B"] as const,
  hr: ["HR-V03"] as const,
} as const;

export const WHAT_IF_LIMITS = {
  unitPriceDeltaPct: { min: -50, max: 50 },
  qtyDeltaPct: { min: -50, max: 50 },
  topVendorDiscountPct: { min: 0, max: 50 },
} as const;

/* -------------------------------------------------------------------------- */
/* FIN-V13: Deterministic What-If Sensitivity Simulator                       */
/* -------------------------------------------------------------------------- */

export interface FinanceWhatIfBaselines {
  readonly totalSpend: number;
  readonly totalQty: number;
  readonly weightedUnitPrice: number;
  readonly topVendorSpend: number;
  readonly topVendorName: string;
  readonly top5ProductsSpend: number;
}

export interface FinanceWhatIfInputs {
  readonly unitPriceDeltaPct: number;
  readonly qtyDeltaPct: number;
  readonly topVendorDiscountPct: number;
}

export interface FinanceWhatIfSuccess {
  readonly status: "ok";
  readonly baselines: FinanceWhatIfBaselines;
  readonly inputs: FinanceWhatIfInputs;
  /** Result of price and quantity sensitivity ONLY (topVendorSavings is NOT subtracted). */
  readonly projectedSpend: number;
  /** Difference between projectedSpend and baseline totalSpend. */
  readonly deltaUsd: number;
  /** Standalone hypothetical savings on baseline topVendorSpend (independent of projectedSpend). */
  readonly topVendorSavings: number;
  readonly topVendorSavingsBasisNote: string;
  readonly limitations: readonly string[];
}

export interface FinanceWhatIfInvalidInput {
  readonly status: "invalid_input";
  readonly message: string;
}

export interface FinanceWhatIfInvalidBaseline {
  readonly status: "invalid_baseline";
  readonly message: string;
}

export type FinanceWhatIfResult =
  | FinanceWhatIfSuccess
  | FinanceWhatIfInvalidInput
  | FinanceWhatIfInvalidBaseline;

const FIN_V13_LIMITATIONS: readonly string[] = [
  "Assumes linear price and quantity sensitivity.",
  "Does not model contractual discount tiers or budget caps.",
  "Is not a time-series forecast.",
  "Does not represent an executed transaction or actual financial commitment.",
];

function isValidBaselineNumber(value: unknown, allowZero = false): value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  return allowZero ? value >= 0 : value > 0;
}

/**
 * Pure deterministic sensitivity simulator for FIN-V13.
 * - Never mutates `baselines` or `inputs`.
 * - Performs intermediate calculations at full precision and applies `roundHalfUp2` once at output.
 * - Keeps `topVendorSavings` strictly independent from `projectedSpend`.
 */
export function simulateFinanceWhatIf(
  baselines: FinanceWhatIfBaselines | null | undefined,
  inputs: FinanceWhatIfInputs,
): FinanceWhatIfResult {
  if (
    !baselines ||
    !isValidBaselineNumber(baselines.totalSpend) ||
    !isValidBaselineNumber(baselines.totalQty) ||
    !isValidBaselineNumber(baselines.weightedUnitPrice) ||
    !isValidBaselineNumber(baselines.topVendorSpend, true) ||
    !isValidBaselineNumber(baselines.top5ProductsSpend, true) ||
    typeof baselines.topVendorName !== "string" ||
    baselines.topVendorName.trim().length === 0
  ) {
    return {
      status: "invalid_baseline",
      message: "Finance What-If baselines are missing or contain invalid numeric values.",
    };
  }

  if (
    baselines.topVendorSpend > baselines.totalSpend ||
    baselines.top5ProductsSpend > baselines.totalSpend
  ) {
    return {
      status: "invalid_baseline",
      message:
        "Finance What-If baselines are logically inconsistent: topVendorSpend and top5ProductsSpend cannot exceed totalSpend.",
    };
  }

  const { unitPriceDeltaPct, qtyDeltaPct, topVendorDiscountPct } = inputs;

  if (
    typeof unitPriceDeltaPct !== "number" ||
    !Number.isFinite(unitPriceDeltaPct) ||
    unitPriceDeltaPct < WHAT_IF_LIMITS.unitPriceDeltaPct.min ||
    unitPriceDeltaPct > WHAT_IF_LIMITS.unitPriceDeltaPct.max
  ) {
    return {
      status: "invalid_input",
      message: `unitPriceDeltaPct must be a finite number between ${WHAT_IF_LIMITS.unitPriceDeltaPct.min} and ${WHAT_IF_LIMITS.unitPriceDeltaPct.max}.`,
    };
  }

  if (
    typeof qtyDeltaPct !== "number" ||
    !Number.isFinite(qtyDeltaPct) ||
    qtyDeltaPct < WHAT_IF_LIMITS.qtyDeltaPct.min ||
    qtyDeltaPct > WHAT_IF_LIMITS.qtyDeltaPct.max
  ) {
    return {
      status: "invalid_input",
      message: `qtyDeltaPct must be a finite number between ${WHAT_IF_LIMITS.qtyDeltaPct.min} and ${WHAT_IF_LIMITS.qtyDeltaPct.max}.`,
    };
  }

  if (
    typeof topVendorDiscountPct !== "number" ||
    !Number.isFinite(topVendorDiscountPct) ||
    topVendorDiscountPct < WHAT_IF_LIMITS.topVendorDiscountPct.min ||
    topVendorDiscountPct > WHAT_IF_LIMITS.topVendorDiscountPct.max
  ) {
    return {
      status: "invalid_input",
      message: `topVendorDiscountPct must be a finite number between ${WHAT_IF_LIMITS.topVendorDiscountPct.min} and ${WHAT_IF_LIMITS.topVendorDiscountPct.max}.`,
    };
  }

  // Exact identity guarantee for (0, 0, 0)
  const rawProjectedSpend =
    unitPriceDeltaPct === 0 && qtyDeltaPct === 0
      ? baselines.totalSpend
      : baselines.totalSpend *
        (1 + unitPriceDeltaPct / 100) *
        (1 + qtyDeltaPct / 100);

  const rawDeltaUsd =
    unitPriceDeltaPct === 0 && qtyDeltaPct === 0
      ? 0
      : rawProjectedSpend - baselines.totalSpend;

  const rawTopVendorSavings =
    topVendorDiscountPct === 0
      ? 0
      : baselines.topVendorSpend * (topVendorDiscountPct / 100);

  return {
    status: "ok",
    baselines: { ...baselines },
    inputs: { unitPriceDeltaPct, qtyDeltaPct, topVendorDiscountPct },
    projectedSpend: roundHalfUp2(rawProjectedSpend),
    deltaUsd: roundHalfUp2(rawDeltaUsd),
    topVendorSavings: roundHalfUp2(rawTopVendorSavings),
    topVendorSavingsBasisNote: `Calculated independently on baseline ${baselines.topVendorName} spend ($${baselines.topVendorSpend.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) and NOT subtracted from projectedSpend.`,
    limitations: FIN_V13_LIMITATIONS,
  };
}

/* -------------------------------------------------------------------------- */
/* Discriminated Evidence Payloads for Phase 1 AI Cards                       */
/* -------------------------------------------------------------------------- */

export type AnalyticAiEvidencePayload =
  | {
      readonly kind: "FIN-A09";
      readonly weightedAvgUnitPrice: number;
      readonly medianUnitPrice: number;
      readonly top20BySpend: FinanceAnalyticsSnapshot["productsAndPricing"]["top20BySpend"];
    }
  | {
      readonly kind: "FIN-A12";
      readonly investigation: FinanceAnalyticsSnapshot["productsAndPricing"]["unitPriceInvestigation"];
    }
  | {
      readonly kind: "FIN-V13";
      readonly baselines: FinanceWhatIfBaselines;
      readonly defaultSimulation: FinanceWhatIfSuccess;
    }
  | {
      readonly kind: "EML-S03";
      readonly lengthDistribution: EmailAnalyticsSnapshot["stage1SpamCorpus"]["lengthDistribution"];
    }
  | {
      readonly kind: "EML-A06";
      readonly externalThreatDomains: EmailAnalyticsSnapshot["stage2RoutingDev"]["externalThreatDomains"];
    }
  | {
      readonly kind: "EML-A07";
      readonly templateDiversityAudit: EmailAnalyticsSnapshot["stage2RoutingDev"]["templateDiversityAudit"];
    }
  | {
      readonly kind: "EML-V01";
      readonly benchmark: EmlV01BenchmarkCard;
    }
  | {
      readonly kind: "HR-S04";
      readonly cohortAttribution: HrAnalyticsSnapshot["resumeCorpus"]["cohortAttribution"];
    }
  | {
      readonly kind: "HR-A04";
      readonly top20SkillCoOccurrences: HrAnalyticsSnapshot["resumeCorpus"]["skillsAnalytics"]["top20SkillCoOccurrences"];
    }
  | {
      readonly kind: "HR-A06";
      readonly recruitmentWorkflowSignals: HrAnalyticsSnapshot["hrEmailDevQueue"]["devSetPolicyChecks"]["hr02RecruitmentWorkflowSignals"];
    }
  | {
      readonly kind: "HR-A07";
      readonly templateDiversityAudit: HrAnalyticsSnapshot["resumeCorpus"]["templateDiversityAudit"];
      readonly identityCollisionsAggregateOnly: HrAnalyticsSnapshot["dataQuality"]["resumeCorpus"]["identityCollisionsAggregateOnly"];
    };

export interface AnalyticAiCardReady {
  readonly id: string;
  readonly department: DepartmentKey;
  readonly status: "ready";
  readonly requiredModules: readonly DepartmentKey[];
  readonly metadata: InsightCatalogEntry;
  readonly payload: AnalyticAiEvidencePayload;
}

export interface AnalyticAiCardUnavailable {
  readonly id: string;
  readonly department: DepartmentKey;
  readonly status: "unavailable";
  readonly requiredModules: readonly DepartmentKey[];
  readonly metadata: InsightCatalogEntry | null;
  readonly unavailableReason: string;
}

export type AnalyticAiCard = AnalyticAiCardReady | AnalyticAiCardUnavailable;

export interface CatalogIntegrityReport {
  readonly missingExpectedPhase1Ids: readonly string[];
  readonly duplicateIdsAcrossCatalogs: readonly string[];
  readonly unmappedPhase1AiIds: readonly string[];
  readonly uninspectedDepartments: readonly DepartmentKey[];
}

export interface Phase1AnalyticAiResult {
  readonly status: "complete" | "partial" | "unavailable";
  readonly disclosureNote: string | null;
  readonly cards: readonly AnalyticAiCard[];
  readonly integrity: CatalogIntegrityReport;
}

/* -------------------------------------------------------------------------- */
/* Phase 2 Blocked AI Catalog                                                 */
/* -------------------------------------------------------------------------- */

export interface BlockedAiInsightItem {
  readonly id: string;
  readonly department: DepartmentKey;
  readonly name: string;
  readonly limitations: string;
  readonly evidenceSource: string;
  readonly calculationMethod: string;
  readonly metadata: InsightCatalogEntry;
}

export interface Phase2BlockedAiCatalogResult {
  readonly status: "complete" | "partial" | "unavailable";
  readonly items: readonly BlockedAiInsightItem[];
  readonly inspectedDepartments: readonly DepartmentKey[];
  readonly uninspectedDepartments: readonly DepartmentKey[];
  readonly disclosureNote: string | null;
}

/* -------------------------------------------------------------------------- */
/* Internal Helpers                                                           */
/* -------------------------------------------------------------------------- */

function buildPayloadForInsight(
  entry: InsightCatalogEntry,
  department: DepartmentKey,
  bundle: AnalyticsBundle,
): AnalyticAiCard {
  const id = entry.id;

  // Cross-domain EML-V01: requires Finance + Email (HR failure never blocks it)
  if (id === "EML-V01") {
    const requiredModules: readonly DepartmentKey[] = ["finance", "email"];
    const bench = selectEmlV01Benchmark(bundle.finance, bundle.email);
    if (bench.status === "unavailable") {
      return {
        id,
        department: "email",
        status: "unavailable",
        requiredModules,
        metadata: entry,
        unavailableReason: bench.reason,
      };
    }
    return {
      id,
      department: "email",
      status: "ready",
      requiredModules,
      metadata: entry,
      payload: { kind: "EML-V01", benchmark: bench },
    };
  }

  // Finance-only AI insights
  if (department === "finance") {
    const requiredModules: readonly DepartmentKey[] = ["finance"];
    if (bundle.finance.status === "error") {
      return {
        id,
        department,
        status: "unavailable",
        requiredModules,
        metadata: entry,
        unavailableReason: bundle.finance.message,
      };
    }
    const fin = bundle.finance.data;
    if (id === "FIN-A09") {
      return {
        id,
        department,
        status: "ready",
        requiredModules,
        metadata: entry,
        payload: {
          kind: "FIN-A09",
          weightedAvgUnitPrice: fin.overview.weightedAvgUnitPrice,
          medianUnitPrice: fin.overview.medianUnitPrice,
          top20BySpend: fin.productsAndPricing.top20BySpend,
        },
      };
    }
    if (id === "FIN-A12") {
      return {
        id,
        department,
        status: "ready",
        requiredModules,
        metadata: entry,
        payload: {
          kind: "FIN-A12",
          investigation: fin.productsAndPricing.unitPriceInvestigation,
        },
      };
    }
    if (id === "FIN-V13") {
      const sim = simulateFinanceWhatIf(fin.whatIfBaselines, {
        unitPriceDeltaPct: 0,
        qtyDeltaPct: 0,
        topVendorDiscountPct: 0,
      });
      if (sim.status !== "ok") {
        return {
          id,
          department,
          status: "unavailable",
          requiredModules,
          metadata: entry,
          unavailableReason: sim.message,
        };
      }
      return {
        id,
        department,
        status: "ready",
        requiredModules,
        metadata: entry,
        payload: {
          kind: "FIN-V13",
          baselines: { ...fin.whatIfBaselines },
          defaultSimulation: sim,
        },
      };
    }
  }

  // Email-only AI insights
  if (department === "email") {
    const requiredModules: readonly DepartmentKey[] = ["email"];
    if (bundle.email.status === "error") {
      return {
        id,
        department,
        status: "unavailable",
        requiredModules,
        metadata: entry,
        unavailableReason: bundle.email.message,
      };
    }
    const eml = bundle.email.data;
    if (id === "EML-S03") {
      return {
        id,
        department,
        status: "ready",
        requiredModules,
        metadata: entry,
        payload: {
          kind: "EML-S03",
          lengthDistribution: eml.stage1SpamCorpus.lengthDistribution,
        },
      };
    }
    if (id === "EML-A06") {
      return {
        id,
        department,
        status: "ready",
        requiredModules,
        metadata: entry,
        payload: {
          kind: "EML-A06",
          externalThreatDomains: eml.stage2RoutingDev.externalThreatDomains,
        },
      };
    }
    if (id === "EML-A07") {
      return {
        id,
        department,
        status: "ready",
        requiredModules,
        metadata: entry,
        payload: {
          kind: "EML-A07",
          templateDiversityAudit: eml.stage2RoutingDev.templateDiversityAudit,
        },
      };
    }
  }

  // HR-only AI insights
  if (department === "hr") {
    const requiredModules: readonly DepartmentKey[] = ["hr"];
    if (bundle.hr.status === "error") {
      return {
        id,
        department,
        status: "unavailable",
        requiredModules,
        metadata: entry,
        unavailableReason: bundle.hr.message,
      };
    }
    const hr = bundle.hr.data;
    if (id === "HR-S04") {
      return {
        id,
        department,
        status: "ready",
        requiredModules,
        metadata: entry,
        payload: {
          kind: "HR-S04",
          cohortAttribution: hr.resumeCorpus.cohortAttribution,
        },
      };
    }
    if (id === "HR-A04") {
      return {
        id,
        department,
        status: "ready",
        requiredModules,
        metadata: entry,
        payload: {
          kind: "HR-A04",
          top20SkillCoOccurrences:
            hr.resumeCorpus.skillsAnalytics.top20SkillCoOccurrences,
        },
      };
    }
    if (id === "HR-A06") {
      return {
        id,
        department,
        status: "ready",
        requiredModules,
        metadata: entry,
        payload: {
          kind: "HR-A06",
          recruitmentWorkflowSignals:
            hr.hrEmailDevQueue.devSetPolicyChecks.hr02RecruitmentWorkflowSignals,
        },
      };
    }
    if (id === "HR-A07") {
      return {
        id,
        department,
        status: "ready",
        requiredModules,
        metadata: entry,
        payload: {
          kind: "HR-A07",
          templateDiversityAudit: hr.resumeCorpus.templateDiversityAudit,
          identityCollisionsAggregateOnly:
            hr.dataQuality.resumeCorpus.identityCollisionsAggregateOnly,
        },
      };
    }
  }

  return {
    id,
    department,
    status: "unavailable",
    requiredModules: [department],
    metadata: entry,
    unavailableReason: `No grounded evidence mapper is registered for Phase 1 AI insight "${id}".`,
  };
}

/* -------------------------------------------------------------------------- */
/* Public Selectors                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Dynamically discovers Phase 1 AI insights (`implementation_phase === "Phase 1" &&
 * presentation_target === "AI"`) from all successfully loaded department snapshots.
 *
 * - Never fabricates cards for missing modules or unknown IDs.
 * - Detects missing expected IDs and duplicate IDs across catalogs.
 * - Reuses `selectEmlV01Benchmark` for EML-V01.
 */
export function selectPhase1AnalyticAiCards(
  bundle: AnalyticsBundle,
): Phase1AnalyticAiResult {
  const cards: AnalyticAiCard[] = [];
  const seenIds = new Set<string>();
  const duplicateIds = new Set<string>();
  const emittedPhase1AiIds = new Set<string>();
  const missingExpectedPhase1Ids: string[] = [];
  const unmappedPhase1AiIds: string[] = [];
  const inspectedDepartments: DepartmentKey[] = [];
  const uninspectedDepartments: DepartmentKey[] = [];

  const sources: readonly [
    DepartmentKey,
    AnalyticsResult<{ readonly insightCatalog: readonly InsightCatalogEntry[] }>,
    readonly string[],
  ][] = [
    ["finance", bundle.finance, EXPECTED_PHASE1_AI_IDS.finance],
    ["email", bundle.email, EXPECTED_PHASE1_AI_IDS.email],
    ["hr", bundle.hr, EXPECTED_PHASE1_AI_IDS.hr],
  ];

  for (const [dept, res, expectedIds] of sources) {
    if (res.status === "error") {
      uninspectedDepartments.push(dept);
      continue;
    }

    inspectedDepartments.push(dept);
    const discoveredIds = new Set<string>();

    for (const entry of res.data.insightCatalog) {
      if (seenIds.has(entry.id)) {
        duplicateIds.add(entry.id);
      } else {
        seenIds.add(entry.id);
      }

      if (
        entry.implementation_phase === "Phase 1" &&
        entry.presentation_target === "AI"
      ) {
        discoveredIds.add(entry.id);
        if (emittedPhase1AiIds.has(entry.id)) {
          continue;
        }
        emittedPhase1AiIds.add(entry.id);

        const card = buildPayloadForInsight(entry, dept, bundle);
        if (
          card.status === "unavailable" &&
          card.unavailableReason.startsWith("No grounded evidence mapper")
        ) {
          unmappedPhase1AiIds.push(entry.id);
        }
        cards.push(card);
      }
    }

    for (const expectedId of expectedIds) {
      if (!discoveredIds.has(expectedId)) {
        missingExpectedPhase1Ids.push(expectedId);
      }
    }
  }

  const status: Phase1AnalyticAiResult["status"] =
    inspectedDepartments.length === 0
      ? "unavailable"
      : uninspectedDepartments.length > 0
        ? "partial"
        : "complete";

  const disclosureNote =
    status === "unavailable"
      ? "Phase 1 Analytic AI catalog could not be inspected because all department snapshots failed to load."
      : status === "partial"
        ? `Phase 1 Analytic AI catalog excludes uninspected department(s): ${uninspectedDepartments.join(", ")}.`
        : null;

  return {
    status,
    disclosureNote,
    cards,
    integrity: {
      missingExpectedPhase1Ids,
      duplicateIdsAcrossCatalogs: Array.from(duplicateIds),
      unmappedPhase1AiIds,
      uninspectedDepartments,
    },
  };
}

/**
 * Dynamically discovers blocked Phase 2 AI insights using the strict AND conjunction:
 * `implementation_phase === "Phase 2" && data_readiness === "Blocked" && presentation_target === "AI"`.
 *
 * Discloses any department whose catalog could not be inspected instead of treating
 * a failed load as an empty catalog.
 */
export function selectPhase2BlockedAiCatalog(
  bundle: AnalyticsBundle,
): Phase2BlockedAiCatalogResult {
  const items: BlockedAiInsightItem[] = [];
  const inspectedDepartments: DepartmentKey[] = [];
  const uninspectedDepartments: DepartmentKey[] = [];

  const sources: readonly [
    DepartmentKey,
    AnalyticsResult<{ readonly insightCatalog: readonly InsightCatalogEntry[] }>,
  ][] = [
    ["finance", bundle.finance],
    ["email", bundle.email],
    ["hr", bundle.hr],
  ];

  for (const [dept, res] of sources) {
    if (res.status === "error") {
      uninspectedDepartments.push(dept);
      continue;
    }
    inspectedDepartments.push(dept);

    for (const entry of res.data.insightCatalog) {
      if (
        entry.implementation_phase === "Phase 2" &&
        entry.data_readiness === "Blocked" &&
        entry.presentation_target === "AI"
      ) {
        items.push({
          id: entry.id,
          department: dept,
          name: entry.name,
          limitations: entry.limitations,
          evidenceSource: entry.evidence_source,
          calculationMethod: entry.calculation_method,
          metadata: entry,
        });
      }
    }
  }

  if (inspectedDepartments.length === 0) {
    return {
      status: "unavailable",
      items: [],
      inspectedDepartments,
      uninspectedDepartments,
      disclosureNote:
        "Phase 2 blocked AI catalog could not be inspected because all department snapshots failed to load.",
    };
  }

  if (uninspectedDepartments.length > 0) {
    return {
      status: "partial",
      items,
      inspectedDepartments,
      uninspectedDepartments,
      disclosureNote: `Phase 2 blocked AI catalog excludes uninspected department(s): ${uninspectedDepartments.join(", ")}.`,
    };
  }

  return {
    status: "complete",
    items,
    inspectedDepartments,
    uninspectedDepartments,
    disclosureNote: null,
  };
}
