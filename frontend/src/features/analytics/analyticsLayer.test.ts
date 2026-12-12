import { describe, expect, it } from "vitest";
import emailSnapshotRaw from "../../../public/data/email-analytics.json?raw";
import financeSnapshotRaw from "../../../public/data/finance-analytics.json?raw";
import hrSnapshotRaw from "../../../public/data/hr-analytics.json?raw";
import {
  selectEmlV01Benchmark,
  selectExecutiveEmailKpi,
  selectExecutiveFinanceKpi,
  selectExecutiveGovernanceKpi,
  selectExecutiveHiddenAnomalies,
  selectExecutiveHrKpi,
  selectHistoricalSpendTrajectory,
  selectKbCoverageGap,
  selectPhaseReadinessRoadmap,
  selectSeparatedFinancialSignals,
} from "./selectors/executiveSelectors";
import {
  EMAIL_ANALYTICS_SCHEMA_VERSION,
  EmailAnalyticsSchema,
} from "./schemas/email.schema";
import {
  FINANCE_ANALYTICS_SCHEMA_VERSION,
  FinanceAnalyticsSchema,
} from "./schemas/finance.schema";
import {
  HR_ANALYTICS_SCHEMA_VERSION,
  HrAnalyticsSchema,
} from "./schemas/hr.schema";
import { loadAllAnalyticsSnapshots } from "./services/analyticsLoader";

type SnapshotFileName =
  | "finance-analytics.json"
  | "email-analytics.json"
  | "hr-analytics.json";

const RAW_SNAPSHOTS: Record<SnapshotFileName, string> = {
  "finance-analytics.json": financeSnapshotRaw,
  "email-analytics.json": emailSnapshotRaw,
  "hr-analytics.json": hrSnapshotRaw,
};

function readPublicSnapshot<T = Record<string, unknown>>(
  fileName: SnapshotFileName,
): T {
  return JSON.parse(RAW_SNAPSHOTS[fileName]) as T;
}

describe("Phase 1 Analytics Typed Data Layer — Schemas & Governance Contracts", () => {
  it("validates all three locked Phase 1 snapshots in public/data/ with exact pinned schemaVersions", () => {
    const fin = FinanceAnalyticsSchema.safeParse(
      readPublicSnapshot("finance-analytics.json"),
    );
    const eml = EmailAnalyticsSchema.safeParse(
      readPublicSnapshot("email-analytics.json"),
    );
    const hr = HrAnalyticsSchema.safeParse(
      readPublicSnapshot("hr-analytics.json"),
    );

    expect(fin.success).toBe(true);
    expect(eml.success).toBe(true);
    expect(hr.success).toBe(true);

    if (fin.success && eml.success && hr.success) {
      expect(fin.data.schemaVersion).toBe(FINANCE_ANALYTICS_SCHEMA_VERSION);
      expect(fin.data.schemaVersion).toBe("1.4.1");
      expect(eml.data.schemaVersion).toBe(EMAIL_ANALYTICS_SCHEMA_VERSION);
      expect(eml.data.schemaVersion).toBe("1.1.3");
      expect(hr.data.schemaVersion).toBe(HR_ANALYTICS_SCHEMA_VERSION);
      expect(hr.data.schemaVersion).toBe("1.1.2");
    }
  });

  it("rejects unapproved schemaVersion strings across Finance, Email, and HR", () => {
    const fin = readPublicSnapshot("finance-analytics.json");
    fin.schemaVersion = "1.4.0";
    expect(FinanceAnalyticsSchema.safeParse(fin).success).toBe(false);

    const eml = readPublicSnapshot("email-analytics.json");
    eml.schemaVersion = "1.1.2";
    expect(EmailAnalyticsSchema.safeParse(eml).success).toBe(false);

    const hr = readPublicSnapshot("hr-analytics.json");
    hr.schemaVersion = "2.0.0";
    expect(HrAnalyticsSchema.safeParse(hr).success).toBe(false);
  });

  it("fails closed on classification ceiling !== 2 or policy classificationLevel > 2 across all three modules", async () => {
    // 1. Finance buildMetadata & policyCompliance ceiling + policy doc level
    const finCeiling = readPublicSnapshot("finance-analytics.json");
    (finCeiling.buildMetadata as Record<string, unknown>).staticPublicAssetClassificationCeiling = 3;
    expect(FinanceAnalyticsSchema.safeParse(finCeiling).success).toBe(false);

    const finPolicyCeiling = readPublicSnapshot("finance-analytics.json");
    (finPolicyCeiling.policyCompliance as Record<string, unknown>).staticPublicClassificationCeiling = 3;
    expect(FinanceAnalyticsSchema.safeParse(finPolicyCeiling).success).toBe(false);

    const finDocLevel = readPublicSnapshot("finance-analytics.json");
    ((finDocLevel.policyCompliance as Record<string, unknown>)
      .publicFinancePoliciesL1ToL2 as Record<string, unknown>[])[0]!.classificationLevel = 3;
    expect(FinanceAnalyticsSchema.safeParse(finDocLevel).success).toBe(false);

    // 2. Email buildMetadata, dataQuality.knowledgeBase, & governanceDocCoverageGap ceiling
    const emlCeiling = readPublicSnapshot("email-analytics.json");
    (emlCeiling.buildMetadata as Record<string, unknown>).staticPublicAssetClassificationCeiling = 3;
    expect(EmailAnalyticsSchema.safeParse(emlCeiling).success).toBe(false);

    const emlKbCeiling = readPublicSnapshot("email-analytics.json");
    ((emlKbCeiling.dataQuality as Record<string, unknown>)
      .knowledgeBase as Record<string, unknown>).staticPublicClassificationCeiling = 4;
    expect(EmailAnalyticsSchema.safeParse(emlKbCeiling).success).toBe(false);

    // 3. HR buildMetadata, dataQuality.knowledgeBase, & governanceAndPolicyCoverage ceiling
    const hrCeiling = readPublicSnapshot("hr-analytics.json");
    (hrCeiling.buildMetadata as Record<string, unknown>).staticPublicAssetClassificationCeiling = 1;
    expect(HrAnalyticsSchema.safeParse(hrCeiling).success).toBe(false);

    const hrGovCeiling = readPublicSnapshot("hr-analytics.json");
    (hrGovCeiling.governanceAndPolicyCoverage as Record<string, unknown>).staticPublicClassificationCeiling = 3;
    expect(HrAnalyticsSchema.safeParse(hrGovCeiling).success).toBe(false);

    // 4. Loader explicit ceiling check rejects ceiling !== 2 without exposing paths
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify(finCeiling), { status: 200 });
    const bundle = await loadAllAnalyticsSnapshots({ fetchFn: mockFetch });
    expect(bundle.finance.status).toBe("error");
    if (bundle.finance.status === "error") {
      expect(bundle.finance.message).not.toContain("finance-analytics.json");
      expect(bundle.finance.message).not.toContain("/data");
    }
  });

  it("rejects forbidden side-channel & unexpected classification keys instead of silently stripping them across all three modules", () => {
    // Finance: forbidden L3/L4 side-channel keys in policyCompliance, dataQuality, buildMetadata, and root
    const finSideChannel = readPublicSnapshot("finance-analytics.json");
    (finSideChannel.policyCompliance as Record<string, unknown>).excludedLevel3PolicyCount = 1;
    expect(FinanceAnalyticsSchema.safeParse(finSideChannel).success).toBe(false);

    const finDqExtra = readPublicSnapshot("finance-analytics.json");
    (finDqExtra.dataQuality as Record<string, unknown>).excludedLevel4PolicyCount = 1;
    expect(FinanceAnalyticsSchema.safeParse(finDqExtra).success).toBe(false);

    const finBmExtra = readPublicSnapshot("finance-analytics.json");
    (finBmExtra.buildMetadata as Record<string, unknown>).restrictedDocManifest = [];
    expect(FinanceAnalyticsSchema.safeParse(finBmExtra).success).toBe(false);

    // Email: forbidden side-channel keys in governanceDocCoverageGap, dataQuality.knowledgeBase, and byDocumentType
    const emlSideChannel = readPublicSnapshot("email-analytics.json");
    ((emlSideChannel.governanceAndCrossDomain as Record<string, unknown>)
      .governanceDocCoverageGap as Record<string, unknown>).excludedLevel3PolicyCount = 2;
    expect(EmailAnalyticsSchema.safeParse(emlSideChannel).success).toBe(false);

    const emlBadDocType = readPublicSnapshot("email-analytics.json");
    const matrixRow = (((emlBadDocType.governanceAndCrossDomain as Record<string, unknown>)
      .governanceDocCoverageGap as Record<string, unknown>)
      .departmentCoverageMatrix as Record<string, unknown>[])[0]!;
    (matrixRow.byDocumentType as Record<string, unknown>).classified_memo = 1;
    expect(EmailAnalyticsSchema.safeParse(emlBadDocType).success).toBe(false);

    // Email: observedL1ToL2DocTypes intentionally allows pre-filter L1–L2 doc type keys with non-negative ints
    const emlObservedTypes = readPublicSnapshot("email-analytics.json");
    (((emlObservedTypes.governanceAndCrossDomain as Record<string, unknown>)
      .governanceDocCoverageGap as Record<string, unknown>)
      .observedL1ToL2DocTypes as Record<string, unknown>).faq = 2;
    expect(EmailAnalyticsSchema.safeParse(emlObservedTypes).success).toBe(true);

    // HR: forbidden side-channel keys in governanceAndPolicyCoverage, dataQuality.knowledgeBase, and policy entries
    const hrSideChannel = readPublicSnapshot("hr-analytics.json");
    (hrSideChannel.governanceAndPolicyCoverage as Record<string, unknown>).excludedLevel4PolicyCount = 2;
    expect(HrAnalyticsSchema.safeParse(hrSideChannel).success).toBe(false);

    const hrKbExtra = readPublicSnapshot("hr-analytics.json");
    ((hrKbExtra.dataQuality as Record<string, unknown>)
      .knowledgeBase as Record<string, unknown>).withheldPolicyTitles = ["secret_hr_03.md"];
    expect(HrAnalyticsSchema.safeParse(hrKbExtra).success).toBe(false);
  });
});

describe("Phase 1 Analytics Loader & Executive Selectors — Fault Isolation & Non-Fabrication", () => {
  const finRaw = () => readPublicSnapshot("finance-analytics.json");
  const emlRaw = () => readPublicSnapshot("email-analytics.json");
  const hrRaw = () => readPublicSnapshot("hr-analytics.json");

  it("reports complete Governance & Roadmap totals when all three snapshots load cleanly", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("finance-analytics.json")) {
        return new Response(JSON.stringify(finRaw()), { status: 200 });
      }
      if (url.endsWith("email-analytics.json")) {
        return new Response(JSON.stringify(emlRaw()), { status: 200 });
      }
      return new Response(JSON.stringify(hrRaw()), { status: 200 });
    };

    const bundle = await loadAllAnalyticsSnapshots({ fetchFn: mockFetch });
    expect(bundle.finance.status).toBe("ready");
    expect(bundle.email.status).toBe("ready");
    expect(bundle.hr.status).toBe("ready");

    const gov = selectExecutiveGovernanceKpi(bundle);
    expect(gov.status).toBe("complete");
    expect(gov.isComplete).toBe(true);
    expect(gov.aboveCeilingWithheldCount).toBe(4);
    expect(gov.aboveCeilingStatus).toBe("ready");
    expect(gov.totalSchemaRejectedRecords).toBe(0);
    expect(gov.schemaRejectedStatus).toBe("ready");
    expect(gov.unavailableModules).toEqual([]);

    const roadmap = selectPhaseReadinessRoadmap(bundle);
    expect(roadmap.status).toBe("complete");
    expect(roadmap.includedModules).toEqual(["finance", "email", "hr"]);
    expect(roadmap.excludedModules).toEqual([]);
    expect(roadmap.exclusionDisclosure).toBeNull();
    if (roadmap.status !== "unavailable") {
      expect(roadmap.totalCount).toBe(58);
      expect(roadmap.readyCount).toBe(41);
      expect(roadmap.partialCount).toBe(5);
      expect(roadmap.blockedCount).toBe(12);
      expect(roadmap.unavailableCount).toBe(0);
    }
  });

  it("isolates HR failure: preserves Finance, Email, KB Gap, and EML-V01 while marking Governance & Roadmap partial without zero-fabrication", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("finance-analytics.json")) {
        return new Response(JSON.stringify(finRaw()), { status: 200 });
      }
      if (url.endsWith("email-analytics.json")) {
        return new Response(JSON.stringify(emlRaw()), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const bundle = await loadAllAnalyticsSnapshots({ fetchFn: mockFetch });

    expect(bundle.finance.status).toBe("ready");
    expect(bundle.email.status).toBe("ready");
    expect(bundle.hr.status).toBe("error");
    if (bundle.hr.status === "error") {
      expect(bundle.hr.message).not.toContain("hr-analytics.json");
      expect(bundle.hr.message).not.toContain("/data/");
    }

    expect(selectExecutiveFinanceKpi(bundle.finance).status).toBe("ready");
    expect(selectExecutiveEmailKpi(bundle.email).status).toBe("ready");
    expect(selectExecutiveHrKpi(bundle.hr).status).toBe("error");

    const emlV01 = selectEmlV01Benchmark(bundle.finance, bundle.email);
    expect(emlV01.status).toBe("ready");
    if (emlV01.status === "ready") {
      expect(emlV01.ratioPct).toBe(135.47);
      expect(emlV01.whatCannotBeConcluded.length).toBeGreaterThanOrEqual(5);
    }

    const signals = selectSeparatedFinancialSignals(bundle.finance, bundle.email);
    expect(signals.executedLedger.status).toBe("ready");
    expect(signals.becAttemptedSignals.status).toBe("ready");

    const kbGap = selectKbCoverageGap(bundle.email);
    expect(kbGap.status).toBe("ready");
    if (kbGap.status === "ready") {
      expect(kbGap.legalPlusSupportHighPriorityCount).toBe(40);
      expect(kbGap.stage2TotalHighPriorityCount).toBe(80);
    }

    const gov = selectExecutiveGovernanceKpi(bundle);
    expect(gov.status).toBe("partial");
    expect(gov.isComplete).toBe(false);
    expect(gov.schemaRejectedStatus).toBe("unavailable");
    expect(gov.totalSchemaRejectedRecords).toBeNull();
    expect(gov.aboveCeilingWithheldCount).toBe(4);
    expect(gov.aboveCeilingStatus).toBe("ready");
    expect(gov.unavailableModules).toEqual(["hr"]);
    expect(gov.aboveCeilingWithheldCount).toBe(4);

    const roadmap = selectPhaseReadinessRoadmap(bundle);
    expect(roadmap.status).toBe("partial");
    expect(roadmap.includedModules).toEqual(["finance", "email"]);
    expect(roadmap.excludedModules).toEqual(["hr"]);
    expect(roadmap.exclusionDisclosure).toContain("HR");
    if (roadmap.status !== "unavailable") {
      expect(roadmap.totalCount).toBe(37);
    }
  });

  it("isolates Finance failure: Email & HR remain ready, while Finance signals, EML-V01, and cross-module Governance totals become unavailable", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("finance-analytics.json")) {
        throw new Error("Simulated network socket failure /data/finance-analytics.json");
      }
      if (url.endsWith("email-analytics.json")) {
        return new Response(JSON.stringify(emlRaw()), { status: 200 });
      }
      return new Response(JSON.stringify(hrRaw()), { status: 200 });
    };

    const bundle = await loadAllAnalyticsSnapshots({ fetchFn: mockFetch });
    expect(bundle.finance.status).toBe("error");
    expect(bundle.email.status).toBe("ready");
    expect(bundle.hr.status).toBe("ready");
    if (bundle.finance.status === "error") {
      expect(bundle.finance.message).not.toContain("finance-analytics.json");
      expect(bundle.finance.message).not.toContain("/data/");
    }

    expect(selectExecutiveFinanceKpi(bundle.finance).status).toBe("error");
    expect(selectExecutiveEmailKpi(bundle.email).status).toBe("ready");
    expect(selectExecutiveHrKpi(bundle.hr).status).toBe("ready");
    expect(selectKbCoverageGap(bundle.email).status).toBe("ready");

    const signals = selectSeparatedFinancialSignals(bundle.finance, bundle.email);
    expect(signals.executedLedger.status).toBe("unavailable");
    expect(signals.financeEmailSignals.status).toBe("unavailable");
    expect(signals.becAttemptedSignals.status).toBe("ready");

    expect(selectEmlV01Benchmark(bundle.finance, bundle.email).status).toBe(
      "unavailable",
    );

    const gov = selectExecutiveGovernanceKpi(bundle);
    expect(gov.status).toBe("partial");
    expect(gov.isComplete).toBe(false);
    expect(gov.totalSchemaRejectedRecords).toBeNull();
    expect(gov.unavailableModules).toEqual(["finance"]);
    expect(gov.aboveCeilingWithheldCount).toBe(4);
    expect(gov.aboveCeilingStatus).toBe("ready");

    const roadmap = selectPhaseReadinessRoadmap(bundle);
    expect(roadmap.status).toBe("partial");
    expect(roadmap.includedModules).toEqual(["email", "hr"]);
    expect(roadmap.excludedModules).toEqual(["finance"]);
    expect(roadmap.exclusionDisclosure).toContain("Finance");
  });

  it("isolates Email failure: Finance & HR remain ready, while KB Gap, BEC signals, above-ceiling count, and EML-V01 become unavailable", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("email-analytics.json")) {
        return new Response("{ malformed json", { status: 200 });
      }
      if (url.endsWith("finance-analytics.json")) {
        return new Response(JSON.stringify(finRaw()), { status: 200 });
      }
      return new Response(JSON.stringify(hrRaw()), { status: 200 });
    };

    const bundle = await loadAllAnalyticsSnapshots({ fetchFn: mockFetch });
    expect(bundle.finance.status).toBe("ready");
    expect(bundle.email.status).toBe("error");
    expect(bundle.hr.status).toBe("ready");

    expect(selectExecutiveFinanceKpi(bundle.finance).status).toBe("ready");
    expect(selectExecutiveEmailKpi(bundle.email).status).toBe("error");
    expect(selectExecutiveHrKpi(bundle.hr).status).toBe("ready");
    expect(selectKbCoverageGap(bundle.email).status).toBe("error");

    const signals = selectSeparatedFinancialSignals(bundle.finance, bundle.email);
    expect(signals.executedLedger.status).toBe("ready");
    expect(signals.financeEmailSignals.status).toBe("ready");
    expect(signals.becAttemptedSignals.status).toBe("unavailable");

    expect(selectEmlV01Benchmark(bundle.finance, bundle.email).status).toBe(
      "unavailable",
    );

    const gov = selectExecutiveGovernanceKpi(bundle);
    expect(gov.status).toBe("partial");
    expect(gov.isComplete).toBe(false);
    expect(gov.aboveCeilingWithheldCount).toBeNull();
    expect(gov.aboveCeilingStatus).toBe("unavailable");
    expect(gov.totalSchemaRejectedRecords).toBeNull();
    expect(gov.unavailableModules).toEqual(["email"]);
  });

  it("returns unavailable (null counts, never fabricated 0s) for Governance and Roadmap when all three modules fail", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response("Service Unavailable", { status: 503 });

    const bundle = await loadAllAnalyticsSnapshots({ fetchFn: mockFetch });
    expect(bundle.finance.status).toBe("error");
    expect(bundle.email.status).toBe("error");
    expect(bundle.hr.status).toBe("error");

    const gov = selectExecutiveGovernanceKpi(bundle);
    expect(gov.status).toBe("unavailable");
    expect(gov.isComplete).toBe(false);
    expect(gov.aboveCeilingWithheldCount).toBeNull();
    expect(gov.totalSchemaRejectedRecords).toBeNull();
    expect(gov.unavailableModules).toEqual(["finance", "email", "hr"]);

    const roadmap = selectPhaseReadinessRoadmap(bundle);
    expect(roadmap.status).toBe("unavailable");
    expect(roadmap.readyCount).toBeNull();
    expect(roadmap.partialCount).toBeNull();
    expect(roadmap.blockedCount).toBeNull();
    expect(roadmap.unavailableCount).toBeNull();
    expect(roadmap.totalCount).toBeNull();
    expect(roadmap.excludedModules).toEqual(["finance", "email", "hr"]);
    expect(roadmap.exclusionDisclosure).toContain("unavailable");
  });

  it("derives EML-V01 numerator, denominator, ratio, and formula dynamically from source fields and guards invalid baselines", () => {
    const finParsed = FinanceAnalyticsSchema.parse(finRaw());
    const emlParsed = EmailAnalyticsSchema.parse(emlRaw());

    // Baseline verification against approved snapshots
    const baseline = selectEmlV01Benchmark(
      { status: "ready", data: finParsed },
      { status: "ready", data: emlParsed },
    );
    expect(baseline.status).toBe("ready");
    if (baseline.status === "ready") {
      expect(baseline.numeratorUsd).toBe(31850);
      expect(baseline.denominatorUsd).toBe(23510.26);
      expect(baseline.ratioPct).toBe(135.47);
      expect(baseline.formula).toBe("($31,850.00 / $23,510.26) × 100 = 135.47%");
    }

    // Dynamic recalculation when source numerator and denominator change
    const updatedFin = structuredClone(finParsed);
    updatedFin.overview.avgCompleteMonthSpend = 20000;

    const updatedEml = structuredClone(emlParsed);
    updatedEml.overview.validatedSingleAmountBecTotalUsd = 25000;
    updatedEml.stage2RoutingDev.becSpoofingAnalysis.validatedSingleAmountBecTotalUsd = 25000;
    updatedEml.governanceAndCrossDomain.crossDomainScaleBenchmark.validatedSingleAmountBecTotalUsd = 25000;

    const recomputed = selectEmlV01Benchmark(
      { status: "ready", data: updatedFin },
      { status: "ready", data: updatedEml },
    );
    expect(recomputed.status).toBe("ready");
    if (recomputed.status === "ready") {
      expect(recomputed.numeratorUsd).toBe(25000);
      expect(recomputed.denominatorUsd).toBe(20000);
      expect(recomputed.ratioPct).toBe(125);
      expect(recomputed.formula).toBe("($25,000.00 / $20,000.00) × 100 = 125.00%");
    }

    // Null or non-positive Finance baseline fails closed to unavailable (never Infinity/NaN/0)
    const nullBaselineFin = structuredClone(finParsed);
    nullBaselineFin.overview.avgCompleteMonthSpend = null;
    expect(
      selectEmlV01Benchmark(
        { status: "ready", data: nullBaselineFin },
        { status: "ready", data: emlParsed },
      ).status,
    ).toBe("unavailable");

    // Internal Email BEC numerator discrepancy fails closed to unavailable
    const inconsistentEml = structuredClone(emlParsed);
    inconsistentEml.overview.validatedSingleAmountBecTotalUsd = 99999;
    expect(
      selectEmlV01Benchmark(
        { status: "ready", data: finParsed },
        { status: "ready", data: inconsistentEml },
      ).status,
    ).toBe("unavailable");
  });

  it("selects 22-month complete Historical Spend Trajectory (Jan 25 – Oct 26) and excludes partial cutoff month", () => {
    const finParsed = FinanceAnalyticsSchema.parse(
      readPublicSnapshot("finance-analytics.json"),
    );

    const trajectory = selectHistoricalSpendTrajectory({
      status: "ready",
      data: finParsed,
    });
    expect(trajectory.status).toBe("ready");
    if (trajectory.status === "ready") {
      expect(trajectory.monthCount).toBe(22);
      expect(trajectory.windowLabel).toBe("Jan 25 – Oct 26");
      expect(trajectory.avgMonthlySpendUsd).toBe(23510.26);
      expect(trajectory.partialMonthsExcludedCount).toBe(1);
      expect(trajectory.months[0]?.label).toBe("Jan 25");
      expect(trajectory.months[21]?.label).toBe("Oct 26");
    }

    expect(
      selectHistoricalSpendTrajectory({
        status: "error",
        message: "Finance unavailable",
      }),
    ).toEqual({
      status: "error",
      message: "Finance unavailable",
    });
  });

  it("derives non-redundant Hidden Anomalies & KPI hygiene fields with per-module fault isolation", () => {
    const finParsed = FinanceAnalyticsSchema.parse(
      readPublicSnapshot("finance-analytics.json"),
    );
    const emlParsed = EmailAnalyticsSchema.parse(
      readPublicSnapshot("email-analytics.json"),
    );
    const hrParsed = HrAnalyticsSchema.parse(
      readPublicSnapshot("hr-analytics.json"),
    );

    const finKpi = selectExecutiveFinanceKpi({
      status: "ready",
      data: finParsed,
    });
    expect(finKpi.status === "ready" && finKpi.avgCompleteMonthSpendUsd).toBe(
      23510.26,
    );

    const hrKpi = selectExecutiveHrKpi({ status: "ready", data: hrParsed });
    expect(hrKpi.status === "ready" && hrKpi.duplicateEmailCount).toBe(18);

    const fullAnomalies = selectExecutiveHiddenAnomalies({
      finance: { status: "ready", data: finParsed },
      email: { status: "ready", data: emlParsed },
      hr: { status: "ready", data: hrParsed },
    });

    expect(fullAnomalies.pricingOutliers).toEqual({
      status: "ready",
      withinProductOutlierCount: 896,
      maxWithinProductMultiplier: 10.68,
      maxVendorProductMultiplier: 11.62,
      topVendorName: "Luxor Furniture",
      topVendorSpendUsd: 20023.33,
    });

    expect(fullAnomalies.unverifiedEmailAndSpoofing).toEqual({
      status: "ready",
      reportedEmailAmountUsd: 156100,
      singleAmountEmailCount: 40,
      spoofedDomain: "company-interna1-billing.com",
      becAttemptCount: 7,
    });

    expect(fullAnomalies.identityAndSkillSkew).toEqual({
      status: "ready",
      duplicateNameCount: 78,
      duplicateEmailCount: 18,
      topSkillPair: {
        skillA: "C++",
        skillB: "Python",
        sharePct: 39.02,
        cvCount: 800,
      },
    });

    const hrDownAnomalies = selectExecutiveHiddenAnomalies({
      finance: { status: "ready", data: finParsed },
      email: { status: "ready", data: emlParsed },
      hr: { status: "error", message: "HR offline" },
    });
    expect(hrDownAnomalies.pricingOutliers.status).toBe("ready");
    expect(hrDownAnomalies.unverifiedEmailAndSpoofing.status).toBe("ready");
    expect(hrDownAnomalies.identityAndSkillSkew).toEqual({
      status: "unavailable",
      message: "HR offline",
    });
  });
});
