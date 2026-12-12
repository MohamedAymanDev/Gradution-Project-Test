import {
  STATIC_PUBLIC_CLASSIFICATION_CEILING,
  type AnalyticsResult,
  type DepartmentKey,
  type InsightCatalogEntry,
} from "../schemas/common.schema";
import { type EmailAnalyticsSnapshot } from "../schemas/email.schema";
import { type FinanceAnalyticsSnapshot } from "../schemas/finance.schema";
import { type HrAnalyticsSnapshot } from "../schemas/hr.schema";
import { type AnalyticsBundle } from "../services/analyticsLoader";

export interface ExecutiveFinanceKpi {
  readonly status: "ready";
  readonly totalInvoiceSpendUsd: number;
  readonly totalInvoices: number;
  readonly avgCompleteMonthSpendUsd: number | null;
  readonly ytdVsSplyPct: number | null;
  readonly ytdYear: number;
  readonly splyYear: number;
  readonly sourceNote: string;
}

export interface ExecutiveEmailKpi {
  readonly status: "ready";
  readonly becAttemptCount: number;
  readonly becAttemptedUsd: number;
  readonly stage2HighPriorityCount: number;
  readonly stage2TotalEmails: number;
  readonly isConfirmedFinancialLoss: false;
  readonly sourceNote: string;
}

export interface ExecutiveHrKpi {
  readonly status: "ready";
  readonly totalCvs: number;
  readonly completeRubricPct: number;
  readonly weightedFieldReadinessPct: number;
  readonly companyCompletenessPct: number;
  readonly duplicateEmailCount: number;
  readonly sourceNote: string;
}

export interface ExecutiveGovernanceKpi {
  readonly status: "complete" | "partial" | "unavailable";
  readonly isComplete: boolean;
  readonly staticCeiling: typeof STATIC_PUBLIC_CLASSIFICATION_CEILING;
  readonly aboveCeilingWithheldCount: number | null;
  readonly aboveCeilingStatus: "ready" | "unavailable";
  readonly aboveCeilingSource: string;
  readonly totalSchemaRejectedRecords: number | null;
  readonly schemaRejectedStatus: "ready" | "unavailable";
  readonly unavailableModules: readonly DepartmentKey[];
  readonly definitionNote: string;
}

export interface ExecutiveKbCoverageGap {
  readonly status: "ready";
  readonly legalPlusSupportHighPriorityCount: number;
  readonly stage2TotalHighPriorityCount: number;
  readonly legalPlusSupportHighPrioritySharePct: number;
  readonly uncoveredDepartments: readonly string[];
  readonly departmentRows: readonly {
    readonly department: string;
    readonly stage2HighPriorityEmails: number;
    readonly l1ToL2PublishedDocsCount: number | null;
    readonly hasPublishedL1ToL2Coverage: boolean | null;
  }[];
  readonly scopeNote: string;
}

export type ExecutiveRoadmapSummary =
  | {
      readonly status: "complete" | "partial";
      readonly readyCount: number;
      readonly partialCount: number;
      readonly blockedCount: number;
      readonly unavailableCount: number;
      readonly totalCount: number;
      readonly includedModules: readonly DepartmentKey[];
      readonly excludedModules: readonly DepartmentKey[];
      readonly exclusionDisclosure: string | null;
      readonly byDepartment: readonly {
        readonly department: DepartmentKey;
        readonly ready: number;
        readonly partial: number;
        readonly blocked: number;
        readonly unavailable: number;
      }[];
    }
  | {
      readonly status: "unavailable";
      readonly readyCount: null;
      readonly partialCount: null;
      readonly blockedCount: null;
      readonly unavailableCount: null;
      readonly totalCount: null;
      readonly includedModules: readonly [];
      readonly excludedModules: readonly DepartmentKey[];
      readonly exclusionDisclosure: string;
      readonly byDepartment: readonly [];
    };

export interface SeparatedFinancialSignals {
  readonly executedLedger:
    | {
        readonly status: "ready";
        readonly totalSpendUsd: number;
        readonly totalInvoices: number;
        readonly avgCompleteMonthSpendUsd: number | null;
        readonly completeMonthCount: number;
        readonly completeMonthWindowLabel: string;
        readonly coverageCaveat: string;
      }
    | { readonly status: "unavailable"; readonly message: string };
  readonly financeEmailSignals:
    | {
        readonly status: "ready";
        readonly reportedAmountUsd: number;
        readonly singleAmountEmailCount: number;
        readonly isExecutedSpend: false;
      }
    | { readonly status: "unavailable"; readonly message: string };
  readonly becAttemptedSignals:
    | {
        readonly status: "ready";
        readonly attemptedAmountUsd: number;
        readonly attemptCount: number;
        readonly isConfirmedFinancialLoss: false;
        readonly isConfirmedSystemBlocked: false;
      }
    | { readonly status: "unavailable"; readonly message: string };
  readonly separationDisclaimer: string;
}

export interface EmlV01BenchmarkCard {
  readonly status: "ready";
  readonly id: "EML-V01";
  readonly title: "EML-V01 — Illustrative Cross-Domain Scale Ratio";
  readonly ratioPct: number;
  readonly numeratorUsd: number;
  readonly numeratorSource: string;
  readonly denominatorUsd: number;
  readonly denominatorSource: string;
  readonly financePeriodLabel: string;
  readonly formula: string;
  readonly interpretation: string;
  readonly whatCannotBeConcluded: readonly string[];
}

export function selectExecutiveFinanceKpi(
  finance: AnalyticsResult<FinanceAnalyticsSnapshot>,
): ExecutiveFinanceKpi | { readonly status: "error"; readonly message: string } {
  if (finance.status === "error") return finance;
  const ov = finance.data.overview;
  return {
    status: "ready",
    totalInvoiceSpendUsd: ov.totalInvoiceSpend,
    totalInvoices: ov.totalInvoices,
    avgCompleteMonthSpendUsd: ov.avgCompleteMonthSpend,
    ytdVsSplyPct: ov.ytdVsSplyPct,
    ytdYear: ov.ytdYear,
    splyYear: ov.splyYear,
    sourceNote: "Executed historical invoice ledger (strictly separated from email signals).",
  };
}

export function selectExecutiveEmailKpi(
  email: AnalyticsResult<EmailAnalyticsSnapshot>,
): ExecutiveEmailKpi | { readonly status: "error"; readonly message: string } {
  if (email.status === "error") return email;
  const ov = email.data.overview;
  return {
    status: "ready",
    becAttemptCount: ov.becAttemptCount,
    becAttemptedUsd: ov.validatedSingleAmountBecTotalUsd,
    stage2HighPriorityCount: ov.stage2HighPriorityCount,
    stage2TotalEmails: ov.stage2TotalEmails,
    isConfirmedFinancialLoss: false,
    sourceNote: "Stage 2 Dev Set — BEC attempts identified (not confirmed financial loss).",
  };
}

export function selectExecutiveHrKpi(
  hr: AnalyticsResult<HrAnalyticsSnapshot>,
): ExecutiveHrKpi | { readonly status: "error"; readonly message: string } {
  if (hr.status === "error") return hr;
  const ov = hr.data.overview;
  const dupEmails =
    hr.data.dataQuality.resumeCorpus.identityCollisionsAggregateOnly
      .duplicateNonEmptyEmailExtraRows;
  return {
    status: "ready",
    totalCvs: ov.totalResumeGroundTruthCvs,
    completeRubricPct: ov.completeRubricRecordsPct,
    weightedFieldReadinessPct: ov.weightedFieldReadinessPct,
    companyCompletenessPct: ov.companyCompletenessPct,
    duplicateEmailCount: dupEmails,
    sourceNote: "CV field-presence readiness under hr_02 rubric (not candidate quality or ATS).",
  };
}

/**
 * Governance KPI:
 * - Above-ceiling count (4) comes ONCE from the enterprise KB audit in `email` (never summed across modules).
 * - Schema-rejected total is ONLY computed when all 3 modules are ready; otherwise `null` / `unavailable` (never 0).
 * - Overall governance status is `complete` (`isComplete: true`) ONLY when all 3 modules are ready and KB-inspected.
 */
export function selectExecutiveGovernanceKpi(
  bundle: AnalyticsBundle,
): ExecutiveGovernanceKpi {
  const unavailableModules: DepartmentKey[] = [];
  if (bundle.finance.status === "error") unavailableModules.push("finance");
  if (bundle.email.status === "error") unavailableModules.push("email");
  if (bundle.hr.status === "error") unavailableModules.push("hr");

  const aboveCeilingWithheldCount =
    bundle.email.status === "ready" &&
    bundle.email.data.governanceAndCrossDomain.governanceDocCoverageGap
      .kbInspectionStatus === "inspected"
      ? bundle.email.data.governanceAndCrossDomain.governanceDocCoverageGap
          .excludedAboveCeilingPolicyCount
      : null;

  const aboveCeilingStatus =
    aboveCeilingWithheldCount !== null ? "ready" : "unavailable";

  if (unavailableModules.length === 3) {
    return {
      status: "unavailable",
      isComplete: false,
      staticCeiling: STATIC_PUBLIC_CLASSIFICATION_CEILING,
      aboveCeilingWithheldCount: null,
      aboveCeilingStatus: "unavailable",
      aboveCeilingSource: "Phase 1 KB Audit (knowledge_docs_T6)",
      totalSchemaRejectedRecords: null,
      schemaRejectedStatus: "unavailable",
      unavailableModules,
      definitionNote:
        "Governance totals are unavailable because Finance, Email, and HR snapshots failed to load.",
    };
  }

  if (
    bundle.finance.status === "ready" &&
    bundle.email.status === "ready" &&
    bundle.hr.status === "ready"
  ) {
    const totalSchemaRejected =
      bundle.finance.data.dataQuality.rejectedRows +
      bundle.email.data.dataQuality.stage1SpamCorpus.rejectedRows +
      bundle.email.data.dataQuality.stage2RoutingDev.rejectedItems +
      bundle.hr.data.dataQuality.resumeCorpus.rejectedItems +
      bundle.hr.data.dataQuality.hrEmailDevQueue.rejectedItems;

    const allKbInspected =
      bundle.finance.data.policyCompliance.kbInspectionStatus === "inspected" &&
      bundle.email.data.governanceAndCrossDomain.governanceDocCoverageGap
        .kbInspectionStatus === "inspected" &&
      bundle.hr.data.governanceAndPolicyCoverage.kbInspectionStatus ===
        "inspected";

    return {
      status: allKbInspected ? "complete" : "partial",
      isComplete: allKbInspected,
      staticCeiling: STATIC_PUBLIC_CLASSIFICATION_CEILING,
      aboveCeilingWithheldCount,
      aboveCeilingStatus,
      aboveCeilingSource: "Phase 1 KB Audit (knowledge_docs_T6)",
      totalSchemaRejectedRecords: totalSchemaRejected,
      schemaRejectedStatus: "ready",
      unavailableModules,
      definitionNote: allKbInspected
        ? "Schema-rejected records across all 5 ingestion stages only (repaired quality defects are audited per module)."
        : "Schema-rejected records are ready across all 5 stages, but KB inspection metadata is incomplete in one or more modules.",
    };
  }

  return {
    status: "partial",
    isComplete: false,
    staticCeiling: STATIC_PUBLIC_CLASSIFICATION_CEILING,
    aboveCeilingWithheldCount,
    aboveCeilingStatus,
    aboveCeilingSource: "Phase 1 KB Audit (knowledge_docs_T6)",
    totalSchemaRejectedRecords: null,
    schemaRejectedStatus: "unavailable",
    unavailableModules,
    definitionNote:
      "Cross-module schema-rejection total is unavailable while one or more department snapshots failed to load.",
  };
}

/** Depends ONLY on `email` snapshot. */
export function selectKbCoverageGap(
  email: AnalyticsResult<EmailAnalyticsSnapshot>,
): ExecutiveKbCoverageGap | { readonly status: "error"; readonly message: string } {
  if (email.status === "error") return email;
  const gap = email.data.governanceAndCrossDomain.governanceDocCoverageGap;
  return {
    status: "ready",
    legalPlusSupportHighPriorityCount: gap.legalPlusSupportHighPriorityCount,
    stage2TotalHighPriorityCount: email.data.overview.stage2HighPriorityCount,
    legalPlusSupportHighPrioritySharePct: gap.legalPlusSupportHighPrioritySharePct,
    uncoveredDepartments: gap.uncoveredOperationalDepartments,
    departmentRows: gap.departmentCoverageMatrix.map((row) => ({
      department: row.department,
      stage2HighPriorityEmails: row.stage2HighPriorityEmails,
      l1ToL2PublishedDocsCount: row.l1ToL2GovernanceDocCount,
      hasPublishedL1ToL2Coverage: row.hasGovernanceCoverage,
    })),
    scopeNote:
      "Stage 2 Dev Set high-priority share vs. published L1–L2 documents in Phase 1 KB (0 published L1–L2 docs does not imply zero internal department knowledge).",
  };
}

function tallyCatalog(entries: readonly InsightCatalogEntry[]) {
  let ready = 0;
  let partial = 0;
  let blocked = 0;
  let unavailable = 0;
  for (const item of entries) {
    if (item.data_readiness === "Ready") ready += 1;
    else if (item.data_readiness === "Partial") partial += 1;
    else if (item.data_readiness === "Blocked") blocked += 1;
    else unavailable += 1;
  }
  return { ready, partial, blocked, unavailable };
}

const DEPARTMENT_LABELS: Record<DepartmentKey, string> = {
  finance: "Finance",
  email: "Email",
  hr: "HR",
};

/**
 * Derived directly from each loaded module's `insightCatalog`.
 * - All 3 failed -> `status: "unavailable"` with `null` counts (never fabricated 0s).
 * - 1 or 2 failed -> `status: "partial"` with explicit `excludedModules` and `exclusionDisclosure`.
 * - All 3 ready -> `status: "complete"`.
 */
export function selectPhaseReadinessRoadmap(
  bundle: AnalyticsBundle,
): ExecutiveRoadmapSummary {
  const includedModules: DepartmentKey[] = [];
  const excludedModules: DepartmentKey[] = [];
  const byDepartment: {
    department: DepartmentKey;
    ready: number;
    partial: number;
    blocked: number;
    unavailable: number;
  }[] = [];

  const entries: [DepartmentKey, AnalyticsResult<{ insightCatalog: InsightCatalogEntry[] }>][] = [
    ["finance", bundle.finance],
    ["email", bundle.email],
    ["hr", bundle.hr],
  ];

  let readyCount = 0;
  let partialCount = 0;
  let blockedCount = 0;
  let unavailableCount = 0;

  for (const [dept, res] of entries) {
    if (res.status === "ready") {
      includedModules.push(dept);
      const t = tallyCatalog(res.data.insightCatalog);
      readyCount += t.ready;
      partialCount += t.partial;
      blockedCount += t.blocked;
      unavailableCount += t.unavailable;
      byDepartment.push({ department: dept, ...t });
    } else {
      excludedModules.push(dept);
    }
  }

  if (includedModules.length === 0) {
    return {
      status: "unavailable",
      readyCount: null,
      partialCount: null,
      blockedCount: null,
      unavailableCount: null,
      totalCount: null,
      includedModules: [],
      excludedModules,
      exclusionDisclosure:
        "Roadmap readiness totals are unavailable because Finance, Email, and HR snapshots failed to load.",
      byDepartment: [],
    };
  }

  const excludedLabels = excludedModules
    .map((dept) => DEPARTMENT_LABELS[dept])
    .join(", ");

  return {
    status: excludedModules.length === 0 ? "complete" : "partial",
    readyCount,
    partialCount,
    blockedCount,
    unavailableCount,
    totalCount: readyCount + partialCount + blockedCount + unavailableCount,
    includedModules,
    excludedModules,
    exclusionDisclosure:
      excludedModules.length === 0
        ? null
        : `Partial roadmap totals (${includedModules.map((d) => DEPARTMENT_LABELS[d]).join(" + ")} only); excludes unavailable module(s): ${excludedLabels}.`,
    byDepartment,
  };
}

/** Depends ONLY on `finance` and `email` (unaffected by `hr` failure). */
export function selectSeparatedFinancialSignals(
  finance: AnalyticsResult<FinanceAnalyticsSnapshot>,
  email: AnalyticsResult<EmailAnalyticsSnapshot>,
): SeparatedFinancialSignals {
  const executedLedger =
    finance.status === "ready"
      ? (() => {
          const completeMonths = finance.data.timeIntelligence.monthlySeries.filter(
            (m) => m.calendarBoundaryCoverage === "full",
          );
          const firstLabel = completeMonths[0]?.label ?? "";
          const lastLabel = completeMonths[completeMonths.length - 1]?.label ?? "";
          return {
            status: "ready" as const,
            totalSpendUsd: finance.data.overview.totalInvoiceSpend,
            totalInvoices: finance.data.overview.totalInvoices,
            avgCompleteMonthSpendUsd: finance.data.overview.avgCompleteMonthSpend,
            completeMonthCount: completeMonths.length,
            completeMonthWindowLabel:
              completeMonths.length > 0
                ? `${firstLabel} – ${lastLabel} · ${completeMonths.length} complete calendar months`
                : "Unavailable",
            coverageCaveat: "Calendar Boundary Only — Source Unverified",
          };
        })()
      : { status: "unavailable" as const, message: finance.message };

  const financeEmailSignals =
    finance.status === "ready"
      ? {
          status: "ready" as const,
          reportedAmountUsd:
            finance.data.financeEmailIntelligence.reportedFinancialAmountUsd,
          singleAmountEmailCount:
            finance.data.financeEmailIntelligence.singleAmountEmailCount,
          isExecutedSpend: false as const,
        }
      : { status: "unavailable" as const, message: finance.message };

  const becAttemptedSignals =
    email.status === "ready"
      ? {
          status: "ready" as const,
          attemptedAmountUsd:
            email.data.stage2RoutingDev.becSpoofingAnalysis
              .validatedSingleAmountBecTotalUsd,
          attemptCount:
            email.data.stage2RoutingDev.becSpoofingAnalysis.totalBecAttempts,
          isConfirmedFinancialLoss: false as const,
          isConfirmedSystemBlocked: false as const,
        }
      : { status: "unavailable" as const, message: email.message };

  return {
    executedLedger,
    financeEmailSignals,
    becAttemptedSignals,
    separationDisclaimer:
      "Strictly separated financial signals. Executed Ledger Spend, Finance Email Signals, and BEC Attempted Amounts are NEVER summed into a single total.",
  };
}

const USD_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Half-up rounding to 2 decimal places matching Finance snapshot `amountPrecisionPolicy:
 * "max_2_decimal_places_decimal_round_half_up"`. Single shared rounding implementation
 * across Executive and Analytic AI selectors.
 */
export function roundHalfUp2(value: number): number {
  if (!Number.isFinite(value)) return value;
  const sign = value < 0 ? -1 : 1;
  const scaled = Math.abs(value) * 100 + 1e-9;
  const rounded = (sign * Math.floor(scaled + 0.5)) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * EML-V01 — Illustrative Cross-Domain Scale Ratio.
 *
 * Exact source fields & validation rule:
 * - Dependency boundary: `finance` and `email` ONLY (`hr` failure never blocks this card).
 * - Numerator (`numeratorUsd`): `email.data.stage2RoutingDev.becSpoofingAnalysis.validatedSingleAmountBecTotalUsd`
 *   (must be finite `>= 0` and internally consistent within `$0.005` with
 *   `email.data.overview.validatedSingleAmountBecTotalUsd` and
 *   `email.data.governanceAndCrossDomain.crossDomainScaleBenchmark.validatedSingleAmountBecTotalUsd`).
 * - Denominator (`denominatorUsd`): `finance.data.overview.avgCompleteMonthSpend`
 *   (must be non-null, finite `> 0`, with `finance.data.overview.completeMonthStatsStatus` starting with `"Available"`).
 * - Ratio (`ratioPct`) & `formula`: computed dynamically from `(numeratorUsd / denominatorUsd) * 100`
 *   rounded to 2 decimal places — never taken from hardcoded formula strings.
 */
export function selectEmlV01Benchmark(
  finance: AnalyticsResult<FinanceAnalyticsSnapshot>,
  email: AnalyticsResult<EmailAnalyticsSnapshot>,
): EmlV01BenchmarkCard | { readonly status: "unavailable"; readonly reason: string } {
  if (finance.status === "error" || email.status === "error") {
    return {
      status: "unavailable",
      reason:
        "Requires both Finance and Email snapshots to compute the illustrative cross-domain scale ratio.",
    };
  }

  const numeratorUsd =
    email.data.stage2RoutingDev.becSpoofingAnalysis
      .validatedSingleAmountBecTotalUsd;
  const overviewBecUsd = email.data.overview.validatedSingleAmountBecTotalUsd;
  const bench = email.data.governanceAndCrossDomain.crossDomainScaleBenchmark;
  const denominatorUsd = finance.data.overview.avgCompleteMonthSpend;

  if (
    !finance.data.overview.completeMonthStatsStatus.startsWith("Available") ||
    denominatorUsd === null ||
    !Number.isFinite(denominatorUsd) ||
    denominatorUsd <= 0
  ) {
    return {
      status: "unavailable",
      reason:
        "Finance complete-month spend baseline is unavailable or non-positive.",
    };
  }

  if (
    !Number.isFinite(numeratorUsd) ||
    numeratorUsd < 0 ||
    Math.abs(overviewBecUsd - numeratorUsd) > 0.005 ||
    Math.abs(bench.validatedSingleAmountBecTotalUsd - numeratorUsd) > 0.005
  ) {
    return {
      status: "unavailable",
      reason:
        "Email BEC single-amount totals failed internal consistency validation.",
    };
  }

  const ratioPct = roundHalfUp2((numeratorUsd / denominatorUsd) * 100);
  const formula = `(${USD_FORMATTER.format(numeratorUsd)} / ${USD_FORMATTER.format(denominatorUsd)}) × 100 = ${ratioPct.toFixed(2)}%`;

  const completeMonths = finance.data.timeIntelligence.monthlySeries.filter(
    (m) => m.calendarBoundaryCoverage === "full",
  );
  const periodLabel =
    completeMonths.length > 0
      ? `${completeMonths[0]?.label} – ${completeMonths[completeMonths.length - 1]?.label} (${completeMonths.length} complete calendar months; Calendar Boundary Only — Source Unverified)`
      : "Complete-month window unavailable";

  return {
    status: "ready",
    id: "EML-V01",
    title: "EML-V01 — Illustrative Cross-Domain Scale Ratio",
    ratioPct,
    numeratorUsd,
    numeratorSource: "BEC attempted wire amount — Email Stage 2 Dev Set (undated)",
    denominatorUsd,
    denominatorSource: "Finance average complete-month spend (executed ledger)",
    financePeriodLabel: periodLabel,
    formula,
    interpretation:
      "Illustrative magnitude comparison only — NOT a time-aligned or equivalent operational comparison.",
    whatCannotBeConcluded: [
      "No verified temporal relationship exists between the undated BEC dev set and the historical Finance ledger.",
      "No causal relationship can be inferred between email threats and ledger spending.",
      "Does NOT represent confirmed financial loss or executed wire transfers.",
      "Does NOT mean BEC attempts exceeded actual company spending.",
      "Does NOT represent a unified enterprise risk or performance score.",
    ],
  };
}

export interface SpendTrajectoryPoint {
  readonly monthKey: string;
  readonly label: string;
  readonly spendUsd: number;
  readonly invoices: number;
  readonly avgInvoiceUsd: number;
}

export interface HistoricalSpendTrajectory {
  readonly status: "ready";
  readonly months: readonly SpendTrajectoryPoint[];
  readonly monthCount: number;
  readonly windowLabel: string;
  readonly avgMonthlySpendUsd: number | null;
  readonly partialMonthsExcludedCount: number;
}

/**
 * Selects the complete-month executed ledger spend series (`calendarBoundaryCoverage === "full"`,
 * e.g. 22 complete months `Jan 25 – Oct 26`) and the computed complete-month average.
 */
export function selectHistoricalSpendTrajectory(
  finance: AnalyticsResult<FinanceAnalyticsSnapshot>,
):
  | HistoricalSpendTrajectory
  | { readonly status: "error"; readonly message: string } {
  if (finance.status === "error") {
    return finance;
  }

  const allMonths = finance.data.timeIntelligence.monthlySeries;
  const completeMonths = allMonths.filter(
    (m) => m.calendarBoundaryCoverage === "full",
  );
  const points: SpendTrajectoryPoint[] = completeMonths.map((m) => ({
    monthKey: m.monthKey,
    label: m.label,
    spendUsd: m.spend,
    invoices: m.invoices,
    avgInvoiceUsd: m.avgInvoice,
  }));

  const firstLabel = points[0]?.label ?? "";
  const lastLabel = points[points.length - 1]?.label ?? "";

  return {
    status: "ready",
    months: points,
    monthCount: points.length,
    windowLabel:
      points.length > 0 ? `${firstLabel} – ${lastLabel}` : "Unavailable",
    avgMonthlySpendUsd: finance.data.overview.avgCompleteMonthSpend,
    partialMonthsExcludedCount: allMonths.length - completeMonths.length,
  };
}

export interface ExecutiveHiddenAnomalies {
  readonly pricingOutliers:
    | {
        readonly status: "ready";
        readonly withinProductOutlierCount: number;
        readonly maxWithinProductMultiplier: number;
        readonly maxVendorProductMultiplier: number;
        readonly topVendorName: string;
        readonly topVendorSpendUsd: number;
      }
    | { readonly status: "unavailable"; readonly message: string };
  readonly unverifiedEmailAndSpoofing:
    | {
        readonly status: "ready";
        readonly reportedEmailAmountUsd: number | null;
        readonly singleAmountEmailCount: number | null;
        readonly spoofedDomain: string | null;
        readonly becAttemptCount: number | null;
      }
    | { readonly status: "unavailable"; readonly message: string };
  readonly identityAndSkillSkew:
    | {
        readonly status: "ready";
        readonly duplicateNameCount: number;
        readonly duplicateEmailCount: number;
        readonly topSkillPair: {
          readonly skillA: string;
          readonly skillB: string;
          readonly sharePct: number;
          readonly cvCount: number;
        } | null;
      }
    | { readonly status: "unavailable"; readonly message: string };
}

/**
 * Derives 3 non-redundant operational anomaly/risk summaries across Finance, Email, and HR
 * with independent per-module fault isolation.
 */
export function selectExecutiveHiddenAnomalies(
  bundle: AnalyticsBundle,
): ExecutiveHiddenAnomalies {
  const pricingOutliers: ExecutiveHiddenAnomalies["pricingOutliers"] =
    bundle.finance.status === "ready"
      ? (() => {
          const inv = bundle.finance.data.productsAndPricing.unitPriceInvestigation;
          const maxProductRatio = inv.topWithinProductCases.reduce(
            (acc, item) => Math.max(acc, item.ratioToWeighted),
            0,
          );
          const maxVendorProductRatio = inv.topWithinVendorProductCases.reduce(
            (acc, item) => Math.max(acc, item.ratioToWeighted),
            0,
          );
          return {
            status: "ready",
            withinProductOutlierCount: inv.withinProductOutlierCount,
            maxWithinProductMultiplier: roundHalfUp2(maxProductRatio),
            maxVendorProductMultiplier: roundHalfUp2(maxVendorProductRatio),
            topVendorName: bundle.finance.data.whatIfBaselines.topVendorName,
            topVendorSpendUsd: bundle.finance.data.whatIfBaselines.topVendorSpend,
          };
        })()
      : { status: "unavailable", message: bundle.finance.message };

  const unverifiedEmailAndSpoofing: ExecutiveHiddenAnomalies["unverifiedEmailAndSpoofing"] =
    bundle.finance.status === "ready" || bundle.email.status === "ready"
      ? {
          status: "ready",
          reportedEmailAmountUsd:
            bundle.finance.status === "ready"
              ? bundle.finance.data.financeEmailIntelligence
                  .reportedFinancialAmountUsd
              : null,
          singleAmountEmailCount:
            bundle.finance.status === "ready"
              ? bundle.finance.data.financeEmailIntelligence
                  .singleAmountEmailCount
              : null,
          spoofedDomain:
            bundle.email.status === "ready"
              ? (bundle.email.data.stage2RoutingDev.becSpoofingAnalysis
                  .spoofedDomainAllowlist[0] ?? null)
              : null,
          becAttemptCount:
            bundle.email.status === "ready"
              ? bundle.email.data.stage2RoutingDev.becSpoofingAnalysis
                  .totalBecAttempts
              : null,
        }
      : { status: "unavailable", message: bundle.email.message };

  const identityAndSkillSkew: ExecutiveHiddenAnomalies["identityAndSkillSkew"] =
    bundle.hr.status === "ready"
      ? (() => {
          const col =
            bundle.hr.data.dataQuality.resumeCorpus
              .identityCollisionsAggregateOnly;
          const pair =
            bundle.hr.data.resumeCorpus.skillsAnalytics
              .top20SkillCoOccurrences[0] ?? null;
          return {
            status: "ready",
            duplicateNameCount: col.duplicateNameExtraRows,
            duplicateEmailCount: col.duplicateNonEmptyEmailExtraRows,
            topSkillPair: pair
              ? {
                  skillA: pair.skillA,
                  skillB: pair.skillB,
                  sharePct: pair.sharePct,
                  cvCount: pair.coOccurrenceCvCount,
                }
              : null,
          };
        })()
      : { status: "unavailable", message: bundle.hr.message };

  return {
    pricingOutliers,
    unverifiedEmailAndSpoofing,
    identityAndSkillSkew,
  };
}
