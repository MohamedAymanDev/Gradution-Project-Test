import { describe, expect, it } from "vitest";
import financeSnapshotRaw from "../../../../public/data/finance-analytics.json?raw";
import {
  buildMetricEvidenceFromCatalog,
  defaultValueTypeForEntry,
} from "../lib/evidenceContract";
import {
  type AnalyticsResult,
  type InsightCatalogEntry,
} from "../schemas/common.schema";
import { type FinanceAnalyticsSnapshot } from "../schemas/finance.schema";
import {
  DEFAULT_FINANCE_FILTER,
  FINANCE_FULL_LEDGER_SCOPE,
  selectFinanceAnomalies,
  selectFinanceCubeSlice,
  selectFinanceEvidenceCatalog,
  selectFinanceFilterOptions,
  selectFinanceGovernanceAndEmails,
  selectFinanceTimeIntelligence,
} from "./financeSelectors";

const parsedFinance = JSON.parse(financeSnapshotRaw) as FinanceAnalyticsSnapshot;
const readyFinance: AnalyticsResult<FinanceAnalyticsSnapshot> = {
  status: "ready",
  data: parsedFinance,
};
const failedFinance: AnalyticsResult<FinanceAnalyticsSnapshot> = {
  status: "error",
  message: "Failed to fetch finance snapshot",
};

describe("financeSelectors", () => {
  it("reconciles unfiltered cube totals, quarters, single-sector vendor integrity, and HHI with Finance overview", () => {
    const slice = selectFinanceCubeSlice(readyFinance, DEFAULT_FINANCE_FILTER);
    expect(slice.status).toBe("ready");
    if (slice.status !== "ready") return;

    expect(slice.isFiltered).toBe(false);
    expect(slice.scope).toEqual(FINANCE_FULL_LEDGER_SCOPE);
    expect(slice.totalSpendUsd).toBe(parsedFinance.overview.totalInvoiceSpend);
    expect(slice.totalInvoices).toBe(parsedFinance.overview.totalInvoices);
    expect(slice.totalQty).toBe(parsedFinance.overview.totalQuantity);
    expect(slice.avgInvoiceUsd).toBe(parsedFinance.overview.avgInvoiceAmount);
    expect(slice.weightedUnitPriceUsd).toBe(
      parsedFinance.overview.weightedAvgUnitPrice,
    );
    expect(slice.activeVendorsCount).toBe(30);
    expect(slice.activeSectorsCount).toBe(5);
    expect(slice.quarterlySeries.map((q) => q.quarter)).toEqual([
      "2025-Q1",
      "2025-Q2",
      "2025-Q3",
      "2025-Q4",
      "2026-Q1",
      "2026-Q2",
      "2026-Q3",
      "2026-Q4",
    ]);
    expect(slice.vendors.every((v) => !v.isMultiSector && v.sectors.length === 1)).toBe(true);
    expect(slice.ytdVsSplyPct).toBe(-3.75);
    expect(slice.concentration?.hhiVendor).toBe(334.5);
    expect(slice.concentration?.plainLabel).toBe("Well Spread");
    expect(slice.concentration?.scope).toBe("all_sectors");
    expect(slice.concentration?.isSingleVendorSlice).toBe(false);
    // Exact unrounded ratio: 95,973.76 / 529,182.36 = 18.1362% -> 18.14%
  // (snapshot overview summed pre-rounded vendor shares to 18.13%)
    expect(slice.concentration?.top5SharePct).toBe(18.14);
    expect(slice.concentration?.topShareLabel).toBe("Top 5 = 18.1%");
    expect(slice.vendors[0]?.vendor).toBe("Luxor Furniture");
  });

  it("slices spend, quarters, and within-sector HHI accurately without NaN on small or empty slices", () => {
    const year2026 = selectFinanceCubeSlice(readyFinance, {
      year: 2026,
      sector: "all",
    });
    expect(year2026.status).toBe("ready");
    if (year2026.status !== "ready") return;

    expect(year2026.isFiltered).toBe(true);
    expect(year2026.scope.kind).toBe("filtered_slice");
    expect(year2026.totalSpendUsd).toBe(parsedFinance.overview.ytdSpend);
    expect(year2026.totalInvoices).toBe(parsedFinance.overview.ytdInvoices);
    expect(year2026.quarterlySeries).toHaveLength(4);
    expect(year2026.ytdVsSplyPct).toBeNull();

    // 5-vendor sector: min possible HHI is 2,000 and topShareLabel avoids "Top 5 = 100%"
    const logistics = selectFinanceCubeSlice(readyFinance, {
      year: "all",
      sector: "Logistics & Supply",
    });
    expect(logistics.status).toBe("ready");
    if (logistics.status !== "ready") return;

    expect(logistics.totalSpendUsd).toBe(89265.2);
    expect(logistics.activeVendorsCount).toBe(5);
    expect(logistics.concentration?.scope).toBe("within_sector");
    expect(logistics.concentration?.minPossibleHhi).toBe(2000);
    expect(logistics.concentration?.topShareLabel).toBe("All 5 vendors");
    expect(logistics.concentration?.isSingleVendorSlice).toBe(false);

    // Single-vendor slice (2026 + Logistics & Supply)
    const logistics2026 = selectFinanceCubeSlice(readyFinance, {
      year: 2026,
      sector: "Logistics & Supply",
    });
    expect(logistics2026.status).toBe("ready");
    if (logistics2026.status !== "ready") return;

    expect(logistics2026.activeVendorsCount).toBe(1);
    expect(logistics2026.concentration?.isSingleVendorSlice).toBe(true);
    expect(logistics2026.concentration?.hhiVendor).toBe(10000);
    expect(logistics2026.concentration?.topShareLabel).toBe("Only 1 vendor");
    expect(logistics2026.quarterlySeries).toHaveLength(1);

    // Empty slice produces clean nulls instead of NaN
    const empty = selectFinanceCubeSlice(readyFinance, {
      year: 2099,
      sector: "Nonexistent",
    });
    expect(empty.status).toBe("ready");
    if (empty.status !== "ready") return;

    expect(empty.totalSpendUsd).toBe(0);
    expect(empty.avgInvoiceUsd).toBeNull();
    expect(empty.weightedUnitPriceUsd).toBeNull();
    expect(empty.concentration).toBeNull();
  });

  it("handles year-less quarter strings and multi-sector vendors defensively in cube aggregation", () => {
    const syntheticFinance: FinanceAnalyticsSnapshot = {
      ...parsedFinance,
      cube: [
        {
          year: 2026,
          quarter: "Q1",
          month: "2026-01",
          sector: "Logistics & Supply",
          vendor: "Cross-Sector Co.",
          invoices: 2,
          spend: 200,
          qty: 10,
        },
        {
          year: 2025,
          quarter: "Q1",
          month: "2025-01",
          sector: "Services & Trade",
          vendor: "Cross-Sector Co.",
          invoices: 1,
          spend: 100,
          qty: 5,
        },
      ],
    };

    const slice = selectFinanceCubeSlice({
      status: "ready",
      data: syntheticFinance,
    });
    expect(slice.status).toBe("ready");
    if (slice.status !== "ready") return;

    // Q1 2025 and Q1 2026 must NOT merge and must sort chronologically by year
    expect(slice.quarterlySeries).toHaveLength(2);
    expect(slice.quarterlySeries[0]).toMatchObject({
      year: 2025,
      quarter: "Q1",
      spendUsd: 100,
    });
    expect(slice.quarterlySeries[1]).toMatchObject({
      year: 2026,
      quarter: "Q1",
      spendUsd: 200,
    });

    // Multi-sector vendor is flagged explicitly instead of silently keeping first sector only
    expect(slice.vendors).toHaveLength(1);
    expect(slice.vendors[0]?.isMultiSector).toBe(true);
    expect(slice.vendors[0]?.sector).toBe("Multiple Sectors");
    expect(slice.vendors[0]?.sectors).toEqual([
      "Logistics & Supply",
      "Services & Trade",
    ]);
  });

  it("keeps email-reported amounts strictly separated from executed ledger spend and exposes governance details", () => {
    const gov = selectFinanceGovernanceAndEmails(readyFinance);
    expect(gov.status).toBe("ready");
    if (gov.status !== "ready") return;

    expect(gov.scope).toEqual(FINANCE_FULL_LEDGER_SCOPE);
    expect(gov.emailIntelligence.isExecutedSpend).toBe(false);
    expect(gov.emailIntelligence.reportedAmountUsd).toBe(156100);
    expect(gov.emailIntelligence.singleAmountEmailCount).toBe(40);
    expect(gov.threeWayMatching.ledgerEligibleCount).toBe(0);
    expect(gov.threeWayMatching.financeEmailPotentialEligibleCount).toBe(37);
    expect(gov.publicPolicies).toHaveLength(2);
    expect(gov.excludedAboveCeilingPolicyCount).toBe(2);
    expect(gov.ocrBenchmarks.scannedImageIsolatedCount).toBe(50);
  });

  it("classifies all 15 Finance insightCatalog entries accurately with filter-aware scope and conservative defaults", () => {
    const filteredEvidence = selectFinanceEvidenceCatalog(readyFinance, {
      year: 2026,
      sector: "all",
    });
    expect(filteredEvidence.status).toBe("ready");
    if (filteredEvidence.status !== "ready") return;

    expect(Object.keys(filteredEvidence.byId)).toHaveLength(15);
    expect(filteredEvidence.activeScope.kind).toBe("filtered_slice");

    // Sliceable metrics adopt filtered_slice scope
    expect(filteredEvidence.byId["FIN-S01"]?.scope.kind).toBe("filtered_slice");
    expect(filteredEvidence.byId["FIN-S01"]?.summaryValue).toContain("240,226.89");
    expect(filteredEvidence.byId["FIN-S01"]?.valueType).toBe("actual");
    expect(filteredEvidence.byId["FIN-S01"]?.presentationTarget).toBe("Both");

    // Verify exact valueType across all remaining catalog entries
    const expectedValueTypes: Record<string, string> = {
      "FIN-S01": "actual",
      "FIN-S02": "actual",
      "FIN-S03": "actual",
      "FIN-S10": "actual",
      "FIN-S14R": "estimated",
      "FIN-A01": "actual",
      "FIN-A09": "actual",
      "FIN-A12": "actual",
      "FIN-A21": "actual",
      "FIN-A23": "actual",
      "FIN-A24": "actual",
      "FIN-V13": "simulated",
      "FIN-E02": "reported_signal",
      "FIN-V01": "unavailable",
      "FIN-V17": "unavailable",
    };

    for (const [id, expectedType] of Object.entries(expectedValueTypes)) {
      expect(filteredEvidence.byId[id]?.valueType).toBe(expectedType);
    }

    // Non-sliceable metrics explicitly keep full_snapshot scope
    expect(filteredEvidence.byId["FIN-S14R"]?.scope.kind).toBe("full_snapshot");
    expect(filteredEvidence.byId["FIN-E02"]?.scope.kind).toBe("full_snapshot");
    expect(filteredEvidence.byId["FIN-V13"]?.scope.kind).toBe("full_snapshot");
    expect(filteredEvidence.byId["FIN-A23"]?.readiness).toBe("Partial");

    // Direct coverage for buildMetricEvidenceFromCatalog (hit + miss) and conservative default
    const directHit = buildMetricEvidenceFromCatalog(
      parsedFinance.insightCatalog,
      "finance",
      "FIN-A01",
      FINANCE_FULL_LEDGER_SCOPE,
    );
    expect(directHit?.id).toBe("FIN-A01");
    expect(directHit?.scope).toEqual(FINANCE_FULL_LEDGER_SCOPE);
    expect(directHit?.presentationTarget).toBe("Both");

    const directMiss = buildMetricEvidenceFromCatalog(
      parsedFinance.insightCatalog,
      "finance",
      "FIN-DOES-NOT-EXIST",
      FINANCE_FULL_LEDGER_SCOPE,
    );
    expect(directMiss).toBeNull();

    const phase2UnblockedMock: InsightCatalogEntry = {
      ...parsedFinance.insightCatalog[0]!,
      implementation_phase: "Phase 2",
      data_readiness: "Ready",
    };
    expect(defaultValueTypeForEntry(phase2UnblockedMock)).toBe("unavailable");
  });

  it("exposes time intelligence, review-candidate anomalies, and filter options", () => {
    const options = selectFinanceFilterOptions(readyFinance);
    const time = selectFinanceTimeIntelligence(readyFinance);
    const anomalies = selectFinanceAnomalies(readyFinance);

    expect(options.status).toBe("ready");
    if (options.status === "ready") {
      expect(options.years).toEqual([2025, 2026]);
      expect(options.sectors).toHaveLength(5);
    }

    expect(time.status).toBe("ready");
    if (time.status === "ready") {
      expect(time.scope).toEqual(FINANCE_FULL_LEDGER_SCOPE);
      expect(time.completeMonthCount).toBe(22);
      expect(time.runRateEstimate.isActual).toBe(false);
      expect(time.runRateEstimate.estimatedFullMonthSpend).toBe(23913.5);
    }

    expect(anomalies.status).toBe("ready");
    if (anomalies.status === "ready") {
      expect(anomalies.scope).toEqual(FINANCE_FULL_LEDGER_SCOPE);
      expect(anomalies.withinVendorProductCount).toBe(495);
      expect(anomalies.withinProductCount).toBe(896);
      expect(anomalies.unusualDaysCount).toBe(35);
    }
  });

  it("propagates snapshot errors cleanly without fabricating zero values", () => {
    expect(selectFinanceFilterOptions(failedFinance).status).toBe("error");
    expect(selectFinanceCubeSlice(failedFinance).status).toBe("error");
    expect(selectFinanceTimeIntelligence(failedFinance).status).toBe("error");
    expect(selectFinanceAnomalies(failedFinance).status).toBe("error");
    expect(selectFinanceGovernanceAndEmails(failedFinance).status).toBe("error");
    expect(selectFinanceEvidenceCatalog(failedFinance).status).toBe("error");
  });
});