import {
  buildEvidenceMapFromCatalog,
  type EvidenceScope,
  type MetricEvidence,
  type MetricEvidenceOverride,
} from "../lib/evidenceContract";
import { type AnalyticsResult } from "../schemas/common.schema";
import { type FinanceAnalyticsSnapshot } from "../schemas/finance.schema";
import { roundHalfUp2 } from "./executiveSelectors";

export type FinanceYearFilter = "all" | number;
export type FinanceSectorFilter = "all" | string;

export interface FinanceSliceFilter {
  readonly year: FinanceYearFilter;
  readonly sector: FinanceSectorFilter;
}

export const DEFAULT_FINANCE_FILTER: FinanceSliceFilter = {
  year: "all",
  sector: "all",
};

export const FINANCE_FULL_LEDGER_SCOPE: EvidenceScope = {
  kind: "full_snapshot",
  label: "Full Ledger",
};

export interface FinanceFilterOptions {
  readonly status: "ready";
  readonly years: readonly number[];
  readonly sectors: readonly string[];
  readonly sectorMappingDisclaimer: string;
}

export interface SlicedVendorRow {
  readonly vendor: string;
  readonly sector: string;
  readonly sectors: readonly string[];
  readonly isMultiSector: boolean;
  readonly invoices: number;
  readonly spendUsd: number;
  readonly qty: number;
  readonly avgInvoiceUsd: number | null;
  readonly shareOfSlicePct: number;
  readonly rank: number;
}

export interface SlicedSectorRow {
  readonly sector: string;
  readonly vendors: number;
  readonly invoices: number;
  readonly spendUsd: number;
  readonly qty: number;
  readonly shareOfSlicePct: number;
}

export interface SlicedMonthlyRow {
  readonly monthKey: string;
  readonly quarter: string;
  readonly year: number;
  readonly spendUsd: number;
  readonly invoices: number;
  readonly qty: number;
}

export interface SlicedQuarterlyRow {
  readonly quarter: string;
  readonly year: number;
  readonly spendUsd: number;
  readonly invoices: number;
  readonly qty: number;
}

export type VendorSpreadPlainLabel =
  | "Well Spread"
  | "Moderately Concentrated"
  | "Concentrated";

export interface FinanceSliceConcentration {
  readonly hhiVendor: number;
  readonly hhiTier:
    | "Unconcentrated"
    | "Moderately Concentrated"
    | "Highly Concentrated";
  readonly plainLabel: VendorSpreadPlainLabel;
  readonly scope: "all_sectors" | "within_sector";
  readonly isSingleVendorSlice: boolean;
  readonly minPossibleHhi: number;
  readonly top5SharePct: number;
  readonly topShareLabel: string;
  readonly activeVendorCount: number;
}

export interface FinanceCubeSliceResult {
  readonly status: "ready";
  readonly filter: FinanceSliceFilter;
  readonly isFiltered: boolean;
  readonly scope: EvidenceScope;
  readonly totalSpendUsd: number;
  readonly totalInvoices: number;
  readonly totalQty: number;
  readonly avgInvoiceUsd: number | null;
  readonly weightedUnitPriceUsd: number | null;
  readonly activeVendorsCount: number;
  readonly activeSectorsCount: number;
  readonly ytdVsSplyPct: number | null;
  readonly ytdYear: number;
  readonly splyYear: number;
  readonly concentration: FinanceSliceConcentration | null;
  readonly sectors: readonly SlicedSectorRow[];
  readonly vendors: readonly SlicedVendorRow[];
  readonly monthlySeries: readonly SlicedMonthlyRow[];
  readonly quarterlySeries: readonly SlicedQuarterlyRow[];
  readonly sectorMappingDisclaimer: string;
}

export interface FinanceTimeIntelligenceResult {
  readonly status: "ready";
  readonly scope: EvidenceScope;
  readonly avgCompleteMonthSpendUsd: number | null;
  readonly completeMonthCount: number;
  readonly completeMonthWindowLabel: string;
  readonly matSpendUsd: number | null;
  readonly matInvoices: number;
  readonly highestCompleteMonth: FinanceAnalyticsSnapshot["overview"]["highestCompleteMonth"];
  readonly lowestCompleteMonth: FinanceAnalyticsSnapshot["overview"]["lowestCompleteMonth"];
  readonly yoyMonthly: FinanceAnalyticsSnapshot["timeIntelligence"]["yoyMonthly"];
  readonly quarterlySeries: FinanceAnalyticsSnapshot["timeIntelligence"]["quarterlySeries"];
  readonly runRateEstimate: FinanceAnalyticsSnapshot["timeIntelligence"]["historicalRunRateEstimate"];
  readonly valueSegments: FinanceAnalyticsSnapshot["distributions"]["valueSegments"];
}

export interface FinanceAnomaliesResult {
  readonly status: "ready";
  readonly scope: EvidenceScope;
  readonly withinVendorProductCount: number;
  readonly topWithinVendorProductCases: FinanceAnalyticsSnapshot["productsAndPricing"]["unitPriceInvestigation"]["topWithinVendorProductCases"];
  readonly withinProductCount: number;
  readonly topWithinProductCases: FinanceAnalyticsSnapshot["productsAndPricing"]["unitPriceInvestigation"]["topWithinProductCases"];
  readonly globalUnitPriceFlaggedCount: number;
  readonly scientificNote: string;
  readonly unusualDaysCount: number;
  readonly activeDayMeanUsd: number;
  readonly p95ThresholdUsd: number;
  readonly unusualSpendingDays: FinanceAnalyticsSnapshot["timeIntelligence"]["unusualSpendingDays"];
}

export interface FinanceGovernanceAndEmailsResult {
  readonly status: "ready";
  readonly scope: EvidenceScope;
  readonly emailIntelligence: {
    readonly isExecutedSpend: false;
    readonly totalFinanceEmails: number;
    readonly singleAmountEmailCount: number;
    readonly reportedAmountUsd: number;
    readonly avgReportedAmountUsd: number;
    readonly potentialThreeWayMatchCount: number;
    readonly withAttachmentCount: number;
    readonly attachmentPct: number;
    readonly disclaimer: string;
  };
  readonly threeWayMatching: FinanceAnalyticsSnapshot["policyCompliance"]["threeWayMatching"];
  readonly approvalRouting: FinanceAnalyticsSnapshot["policyCompliance"]["approvalRouting"];
  readonly publicPolicies: FinanceAnalyticsSnapshot["policyCompliance"]["publicFinancePoliciesL1ToL2"];
  readonly excludedAboveCeilingPolicyCount: number;
  readonly classificationSecurityNote: string;
  readonly ocrBenchmarks: FinanceAnalyticsSnapshot["ocrBenchmarksIsolated"];
}

function roundHalfUp1(value: number): number {
  if (!Number.isFinite(value)) return value;
  const sign = value < 0 ? -1 : 1;
  const scaled = Math.abs(value) * 10 + 1e-9;
  const rounded = (sign * Math.floor(scaled + 0.5)) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function parseQuarterOrder(quarter: string): number {
  const match = /Q([1-4])/i.exec(quarter);
  return match ? Number(match[1]) : 99;
}

/**
 * Matches Finance snapshot DOJ 2010 HHI thresholds (`< 1,500` Unconcentrated,
 * `1,500–2,499.9` Moderately Concentrated, `>= 2,500` Highly Concentrated).
 */
function classifyHhi(hhi: number): {
  readonly hhiTier: FinanceSliceConcentration["hhiTier"];
  readonly plainLabel: VendorSpreadPlainLabel;
} {
  if (hhi < 1500) {
    return { hhiTier: "Unconcentrated", plainLabel: "Well Spread" };
  }
  if (hhi < 2500) {
    return {
      hhiTier: "Moderately Concentrated",
      plainLabel: "Moderately Concentrated",
    };
  }
  return { hhiTier: "Highly Concentrated", plainLabel: "Concentrated" };
}

function formatSliceScope(filter: FinanceSliceFilter): EvidenceScope {
  const isFiltered = filter.year !== "all" || filter.sector !== "all";
  if (!isFiltered) return FINANCE_FULL_LEDGER_SCOPE;

  const parts: string[] = [];
  const activeFilters: Record<string, string | number> = {};
  if (filter.year !== "all") {
    parts.push(String(filter.year));
    activeFilters.year = filter.year;
  }
  if (filter.sector !== "all") {
    parts.push(filter.sector);
    activeFilters.sector = filter.sector;
  }

  return {
    kind: "filtered_slice",
    label: `Filtered (${parts.join(" · ")})`,
    filters: activeFilters,
  };
}

function formatUsdExact(value: number): string {
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function selectFinanceFilterOptions(
  finance: AnalyticsResult<FinanceAnalyticsSnapshot>,
): FinanceFilterOptions | { readonly status: "error"; readonly message: string } {
  if (finance.status === "error") return finance;

  const yearSet = new Set<number>();
  for (const row of finance.data.cube) {
    yearSet.add(row.year);
  }

  return {
    status: "ready",
    years: Array.from(yearSet).sort((a, b) => a - b),
    sectors: finance.data.vendorsAndSectors.sectors.map((s) => s.sector),
    sectorMappingDisclaimer:
      finance.data.vendorsAndSectors.sectorMappingDisclaimer,
  };
}

/**
 * Slices Finance ledger metrics using the pre-aggregated `cube` by year and sector.
 * Recomputes vendor ranking (preserving multi-sector detection), sector shares,
 * chronologically ordered quarterly/monthly series, and HHI dynamically.
 */
export function selectFinanceCubeSlice(
  finance: AnalyticsResult<FinanceAnalyticsSnapshot>,
  filter: FinanceSliceFilter = DEFAULT_FINANCE_FILTER,
):
  | FinanceCubeSliceResult
  | { readonly status: "error"; readonly message: string } {
  if (finance.status === "error") return finance;

  const isFiltered = filter.year !== "all" || filter.sector !== "all";
  const scope = formatSliceScope(filter);
  const rows = finance.data.cube.filter((row) => {
    if (filter.year !== "all" && row.year !== filter.year) return false;
    if (filter.sector !== "all" && row.sector !== filter.sector) return false;
    return true;
  });

  let rawSpend = 0;
  let totalInvoices = 0;
  let totalQty = 0;

  const vendorAcc = new Map<
    string,
    { sectors: Set<string>; invoices: number; spend: number; qty: number }
  >();
  const sectorAcc = new Map<
    string,
    { vendors: Set<string>; invoices: number; spend: number; qty: number }
  >();
  const monthAcc = new Map<
    string,
    { quarter: string; year: number; spend: number; invoices: number; qty: number }
  >();
  const quarterAcc = new Map<
    string,
    { quarter: string; year: number; spend: number; invoices: number; qty: number }
  >();

  for (const row of rows) {
    rawSpend += row.spend;
    totalInvoices += row.invoices;
    totalQty += row.qty;

    const existingVendor = vendorAcc.get(row.vendor);
    if (existingVendor) {
      existingVendor.sectors.add(row.sector);
      existingVendor.invoices += row.invoices;
      existingVendor.spend += row.spend;
      existingVendor.qty += row.qty;
    } else {
      vendorAcc.set(row.vendor, {
        sectors: new Set([row.sector]),
        invoices: row.invoices,
        spend: row.spend,
        qty: row.qty,
      });
    }

    const existingSector = sectorAcc.get(row.sector);
    if (existingSector) {
      existingSector.vendors.add(row.vendor);
      existingSector.invoices += row.invoices;
      existingSector.spend += row.spend;
      existingSector.qty += row.qty;
    } else {
      sectorAcc.set(row.sector, {
        vendors: new Set([row.vendor]),
        invoices: row.invoices,
        spend: row.spend,
        qty: row.qty,
      });
    }

    const existingMonth = monthAcc.get(row.month);
    if (existingMonth) {
      existingMonth.spend += row.spend;
      existingMonth.invoices += row.invoices;
      existingMonth.qty += row.qty;
    } else {
      monthAcc.set(row.month, {
        quarter: row.quarter,
        year: row.year,
        spend: row.spend,
        invoices: row.invoices,
        qty: row.qty,
      });
    }

    const quarterKey = `${row.year}::${row.quarter}`;
    const existingQuarter = quarterAcc.get(quarterKey);
    if (existingQuarter) {
      existingQuarter.spend += row.spend;
      existingQuarter.invoices += row.invoices;
      existingQuarter.qty += row.qty;
    } else {
      quarterAcc.set(quarterKey, {
        quarter: row.quarter,
        year: row.year,
        spend: row.spend,
        invoices: row.invoices,
        qty: row.qty,
      });
    }
  }

  const totalSpendUsd = roundHalfUp2(rawSpend);
  const avgInvoiceUsd =
    totalInvoices > 0 ? roundHalfUp2(rawSpend / totalInvoices) : null;
  const weightedUnitPriceUsd =
    totalQty > 0 ? roundHalfUp2(rawSpend / totalQty) : null;

  const sortedVendors = Array.from(vendorAcc.entries())
    .sort((a, b) => b[1].spend - a[1].spend || a[0].localeCompare(b[0]))
    .map(([vendor, acc], index): SlicedVendorRow => {
      const sharePct = rawSpend > 0 ? (acc.spend / rawSpend) * 100 : 0;
      const sectors = Array.from(acc.sectors).sort((a, b) => a.localeCompare(b));
      const isMultiSector = sectors.length > 1;
      return {
        vendor,
        sector: isMultiSector ? "Multiple Sectors" : (sectors[0] ?? "Unknown"),
        sectors,
        isMultiSector,
        invoices: acc.invoices,
        spendUsd: roundHalfUp2(acc.spend),
        qty: acc.qty,
        avgInvoiceUsd:
          acc.invoices > 0 ? roundHalfUp2(acc.spend / acc.invoices) : null,
        shareOfSlicePct: roundHalfUp2(sharePct),
        rank: index + 1,
      };
    });

  const sortedSectors = Array.from(sectorAcc.entries())
    .sort((a, b) => b[1].spend - a[1].spend || a[0].localeCompare(b[0]))
    .map(([sector, acc]): SlicedSectorRow => ({
      sector,
      vendors: acc.vendors.size,
      invoices: acc.invoices,
      spendUsd: roundHalfUp2(acc.spend),
      qty: acc.qty,
      shareOfSlicePct:
        rawSpend > 0 ? roundHalfUp2((acc.spend / rawSpend) * 100) : 0,
    }));

  const monthlySeries = Array.from(monthAcc.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([monthKey, acc]): SlicedMonthlyRow => ({
      monthKey,
      quarter: acc.quarter,
      year: acc.year,
      spendUsd: roundHalfUp2(acc.spend),
      invoices: acc.invoices,
      qty: acc.qty,
    }));

  const quarterlySeries = Array.from(quarterAcc.values())
    .sort(
      (a, b) =>
        a.year - b.year ||
        parseQuarterOrder(a.quarter) - parseQuarterOrder(b.quarter) ||
        a.quarter.localeCompare(b.quarter),
    )
    .map(
      (acc): SlicedQuarterlyRow => ({
        quarter: acc.quarter,
        year: acc.year,
        spendUsd: roundHalfUp2(acc.spend),
        invoices: acc.invoices,
        qty: acc.qty,
      }),
    );

  let concentration: FinanceSliceConcentration | null = null;
  if (rawSpend > 0 && sortedVendors.length > 0) {
    let rawHhi = 0;
    for (const acc of vendorAcc.values()) {
      const sharePct = (acc.spend / rawSpend) * 100;
      rawHhi += sharePct * sharePct;
    }
    const hhiVendor = roundHalfUp1(rawHhi);
    const { hhiTier, plainLabel } = classifyHhi(hhiVendor);
    const activeVendorCount = sortedVendors.length;
    const minPossibleHhi = roundHalfUp1(10000 / activeVendorCount);

    const top5RawSpend = Array.from(vendorAcc.values())
      .sort((a, b) => b.spend - a.spend)
      .slice(0, 5)
      .reduce((sum, item) => sum + item.spend, 0);
    const top5SharePct = roundHalfUp2((top5RawSpend / rawSpend) * 100);

    const topShareLabel =
      activeVendorCount === 1
        ? "Only 1 vendor"
        : activeVendorCount <= 5
          ? `All ${activeVendorCount} vendors`
          : `Top 5 = ${roundHalfUp1(top5SharePct).toFixed(1)}%`;

    concentration = {
      hhiVendor,
      hhiTier,
      plainLabel,
      scope: filter.sector === "all" ? "all_sectors" : "within_sector",
      isSingleVendorSlice: activeVendorCount === 1,
      minPossibleHhi,
      top5SharePct,
      topShareLabel,
      activeVendorCount,
    };
  }

  return {
    status: "ready",
    filter,
    isFiltered,
    scope,
    totalSpendUsd,
    totalInvoices,
    totalQty,
    avgInvoiceUsd,
    weightedUnitPriceUsd,
    activeVendorsCount: sortedVendors.length,
    activeSectorsCount: sortedSectors.length,
    ytdVsSplyPct: isFiltered ? null : finance.data.overview.ytdVsSplyPct,
    ytdYear: finance.data.overview.ytdYear,
    splyYear: finance.data.overview.splyYear,
    concentration,
    sectors: sortedSectors,
    vendors: sortedVendors,
    monthlySeries,
    quarterlySeries,
    sectorMappingDisclaimer:
      finance.data.vendorsAndSectors.sectorMappingDisclaimer,
  };
}

/** Full-ledger time intelligence (YoY comparison, quarterly cadence, Nov pacing estimate). */
export function selectFinanceTimeIntelligence(
  finance: AnalyticsResult<FinanceAnalyticsSnapshot>,
):
  | FinanceTimeIntelligenceResult
  | { readonly status: "error"; readonly message: string } {
  if (finance.status === "error") return finance;

  const ov = finance.data.overview;
  const ti = finance.data.timeIntelligence;
  const completeMonths = ti.monthlySeries.filter(
    (m) => m.calendarBoundaryCoverage === "full",
  );
  const firstLabel = completeMonths[0]?.label ?? "";
  const lastLabel = completeMonths[completeMonths.length - 1]?.label ?? "";

  return {
    status: "ready",
    scope: FINANCE_FULL_LEDGER_SCOPE,
    avgCompleteMonthSpendUsd: ov.avgCompleteMonthSpend,
    completeMonthCount: completeMonths.length,
    completeMonthWindowLabel:
      completeMonths.length > 0 ? `${firstLabel} – ${lastLabel}` : "Unavailable",
    matSpendUsd: ov.matSpend,
    matInvoices: ov.matInvoices,
    highestCompleteMonth: ov.highestCompleteMonth,
    lowestCompleteMonth: ov.lowestCompleteMonth,
    yoyMonthly: ti.yoyMonthly,
    quarterlySeries: ti.quarterlySeries,
    runRateEstimate: ti.historicalRunRateEstimate,
    valueSegments: finance.data.distributions.valueSegments,
  };
}

/** Full-ledger pricing check candidates and high-spend days (review candidates only). */
export function selectFinanceAnomalies(
  finance: AnalyticsResult<FinanceAnalyticsSnapshot>,
):
  | FinanceAnomaliesResult
  | { readonly status: "error"; readonly message: string } {
  if (finance.status === "error") return finance;

  const inv = finance.data.productsAndPricing.unitPriceInvestigation;
  const daily = finance.data.timeIntelligence.dailyStats;

  return {
    status: "ready",
    scope: FINANCE_FULL_LEDGER_SCOPE,
    withinVendorProductCount: inv.withinVendorProductOutlierCount,
    topWithinVendorProductCases: inv.topWithinVendorProductCases,
    withinProductCount: inv.withinProductOutlierCount,
    topWithinProductCases: inv.topWithinProductCases,
    globalUnitPriceFlaggedCount: inv.globalUnitPriceFlaggedCount,
    scientificNote: inv.scientificNote,
    unusualDaysCount: daily.totalUnusualDays,
    activeDayMeanUsd: daily.mean,
    p95ThresholdUsd: daily.p95Threshold,
    unusualSpendingDays: finance.data.timeIntelligence.unusualSpendingDays,
  };
}

/** Full-ledger approval routing, strictly separated email amounts, L1-L2 policies, and OCR isolation. */
export function selectFinanceGovernanceAndEmails(
  finance: AnalyticsResult<FinanceAnalyticsSnapshot>,
):
  | FinanceGovernanceAndEmailsResult
  | { readonly status: "error"; readonly message: string } {
  if (finance.status === "error") return finance;

  const emailIntel = finance.data.financeEmailIntelligence;
  const policy = finance.data.policyCompliance;

  return {
    status: "ready",
    scope: FINANCE_FULL_LEDGER_SCOPE,
    emailIntelligence: {
      isExecutedSpend: false,
      totalFinanceEmails: emailIntel.totalFinanceEmails,
      singleAmountEmailCount: emailIntel.singleAmountEmailCount,
      reportedAmountUsd: emailIntel.reportedFinancialAmountUsd,
      avgReportedAmountUsd: emailIntel.avgReportedAmountUsd,
      potentialThreeWayMatchCount: emailIntel.potentialThreeWayMatchEligibleCount,
      withAttachmentCount: emailIntel.withAttachmentCount,
      attachmentPct: emailIntel.attachmentPct,
      disclaimer: emailIntel.disclaimer,
    },
    threeWayMatching: policy.threeWayMatching,
    approvalRouting: policy.approvalRouting,
    publicPolicies: policy.publicFinancePoliciesL1ToL2,
    excludedAboveCeilingPolicyCount: policy.excludedAboveCeilingPolicyCount,
    classificationSecurityNote: policy.classificationSecurityNote,
    ocrBenchmarks: finance.data.ocrBenchmarksIsolated,
  };
}

/**
 * Filter-aware evidence map consumable by both FinanceDashboardView and Data Copilot.
 * Cube-sliceable metrics reflect the active filter scope; full-ledger-only metrics
 * explicitly preserve `FINANCE_FULL_LEDGER_SCOPE` and their exact `valueType`.
 */
export function selectFinanceEvidenceCatalog(
  finance: AnalyticsResult<FinanceAnalyticsSnapshot>,
  filter: FinanceSliceFilter = DEFAULT_FINANCE_FILTER,
):
  | {
      readonly status: "ready";
      readonly activeScope: EvidenceScope;
      readonly byId: Readonly<Record<string, MetricEvidence>>;
    }
  | { readonly status: "error"; readonly message: string } {
  if (finance.status === "error") return finance;

  const slice = selectFinanceCubeSlice(finance, filter);
  if (slice.status === "error") return slice;

  const runRate = finance.data.timeIntelligence.historicalRunRateEstimate;
  const emailIntel = finance.data.financeEmailIntelligence;
  const threeWay = finance.data.policyCompliance.threeWayMatching;

  const overrides: Record<string, MetricEvidenceOverride> = {
    "FIN-S01": {
      summaryValue: formatUsdExact(slice.totalSpendUsd),
      valueType: "actual",
      scope: slice.scope,
    },
    "FIN-S02": {
      summaryValue: `${slice.totalInvoices.toLocaleString("en-US")} invoices`,
      valueType: "actual",
      scope: slice.scope,
    },
    "FIN-S03": {
      summaryValue:
        slice.avgInvoiceUsd !== null
          ? `Avg ${formatUsdExact(slice.avgInvoiceUsd)}`
          : "Unavailable for empty slice",
      valueType: slice.avgInvoiceUsd !== null ? "actual" : "unavailable",
      scope: slice.scope,
    },
    "FIN-S14R":
    runRate.estimatedFullMonthSpend !== null
      ? {
          summaryValue: `${formatUsdExact(runRate.estimatedFullMonthSpend)} (Nov pacing estimate from ${runRate.daysElapsed} days)`,
          valueType: "estimated",
          scope: FINANCE_FULL_LEDGER_SCOPE,
        }
      : {
          summaryValue: "Unavailable",
          valueType: "unavailable",
          scope: FINANCE_FULL_LEDGER_SCOPE,
        },
    "FIN-A01": {
      summaryValue: slice.concentration
        ? `HHI ${slice.concentration.hhiVendor} (${slice.concentration.hhiTier}; ${slice.concentration.topShareLabel})`
        : "Unavailable for empty slice",
      valueType: slice.concentration ? "actual" : "unavailable",
      scope: slice.scope,
    },
    "FIN-A23": {
      summaryValue: `${threeWay.ledgerEligibleCount} ledger invoices eligible; ${threeWay.financeEmailPotentialEligibleCount} finance emails potentially eligible (requires PO & GRN)`,
      valueType: "actual",
      scope: FINANCE_FULL_LEDGER_SCOPE,
    },
    "FIN-E02": {
      summaryValue: `${formatUsdExact(emailIntel.reportedFinancialAmountUsd)} (${emailIntel.singleAmountEmailCount} finance emails — not executed spend)`,
      valueType: "reported_signal",
      scope: FINANCE_FULL_LEDGER_SCOPE,
    },
    "FIN-V13": {
      valueType: "simulated",
      scope: FINANCE_FULL_LEDGER_SCOPE,
    },
    "FIN-V01": {
      valueType: "unavailable",
      scope: FINANCE_FULL_LEDGER_SCOPE,
    },
    "FIN-V17": {
      valueType: "unavailable",
      scope: FINANCE_FULL_LEDGER_SCOPE,
    },
  };

  const byId = buildEvidenceMapFromCatalog(
    finance.data.insightCatalog,
    "finance",
    FINANCE_FULL_LEDGER_SCOPE,
    overrides,
  );

  return {
    status: "ready",
    activeScope: slice.scope,
    byId,
  };
}