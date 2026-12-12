import { describe, expect, it } from "vitest";
import rawEmailAnalyticsJson from "../../../../public/data/email-analytics.json?raw";
import { type AnalyticsResult } from "../schemas/common.schema";
import {
  EmailAnalyticsSchema,
  type EmailAnalyticsSnapshot,
} from "../schemas/email.schema";
import {
  DEFAULT_EMAIL_FILTER,
  EMAIL_STAGE1_SCOPE,
  EMAIL_STAGE2_SCOPE,
  selectEmailEvidenceCatalog,
  selectEmailFilterOptions,
  selectEmailGovernanceAndBec,
  selectEmailKpis,
  selectEmailStage1Signals,
  selectEmailStage2CubeSlice,
} from "./emailSelectors";

function loadRealEmailSnapshot(): EmailAnalyticsSnapshot {
  return EmailAnalyticsSchema.parse(JSON.parse(rawEmailAnalyticsJson));
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const prop of Object.values(value as Record<string, unknown>)) {
      deepFreeze(prop);
    }
  }
  return value;
}

const realSnapshot = deepFreeze(loadRealEmailSnapshot());
const readyEmail: AnalyticsResult<EmailAnalyticsSnapshot> = {
  status: "ready",
  data: realSnapshot,
};
const errorEmail: AnalyticsResult<EmailAnalyticsSnapshot> = {
  status: "error",
  message: "Failed to load email-analytics.json",
};

describe("emailSelectors — error propagation and filter options", () => {
  it("propagates error results cleanly across all selectors without crashing", () => {
    expect(selectEmailFilterOptions(errorEmail)).toEqual(errorEmail);
    expect(selectEmailStage2CubeSlice(errorEmail)).toEqual(errorEmail);
    expect(selectEmailKpis(errorEmail)).toEqual(errorEmail);
    expect(selectEmailGovernanceAndBec(errorEmail)).toEqual(errorEmail);
    expect(selectEmailStage1Signals(errorEmail)).toEqual(errorEmail);
    expect(selectEmailEvidenceCatalog(errorEmail)).toEqual(errorEmail);
  });

  it("derives ordered categories dynamically from snapshot and exposes canonical priorities", () => {
    const options = selectEmailFilterOptions(readyEmail);
    expect(options.status).toBe("ready");
    if (options.status !== "ready") return;

    expect(options.categories).toEqual([
      "general",
      "finance",
      "hr",
      "legal",
      "support",
      "spam",
    ]);
    expect(options.priorities).toEqual(["high", "medium", "low"]);
  });
});

describe("emailSelectors — Stage 2 cube slice parity, filtering, and empty-slice safety", () => {
  it("matches snapshot.stage2RoutingDev exactly when unfiltered with zero drift", () => {
    const slice = selectEmailStage2CubeSlice(readyEmail, DEFAULT_EMAIL_FILTER);
    expect(slice.status).toBe("ready");
    if (slice.status !== "ready") return;

    expect(slice.isFiltered).toBe(false);
    expect(slice.isEmptySlice).toBe(false);
    expect(slice.isLiveInboxTraffic).toBe(false);
    expect(slice.hasTimestamps).toBe(false);
    expect(slice.isOcrWorkloadProof).toBe(false);
    expect(slice.scope).toEqual(EMAIL_STAGE2_SCOPE);

    expect(slice.totalEmails).toBe(300);
    expect(slice.stage2TotalEmails).toBe(300);
    expect(slice.shareOfStage2Pct).toBe(100);
    expect(slice.highPriorityCount).toBe(80);
    expect(slice.mediumPriorityCount).toBe(86);
    expect(slice.lowPriorityCount).toBe(134);
    expect(slice.highPriorityPct).toBe(26.67);
    expect(slice.attachmentCount).toBe(107);
    expect(slice.attachmentRatePct).toBe(35.67);
    expect(slice.financePlusLegalAttachments).toBe(56);
    expect(slice.financePlusLegalShareOfSliceAttachmentsPct).toBe(52.34);

    // Exact per-category parity
    expect(
      slice.byCategory.map((c) => [c.category, c.total, c.attachments]),
    ).toEqual(
      realSnapshot.stage2RoutingDev.byCategory.map((c) => [
        c.category,
        c.count,
        c.attachments,
      ]),
    );

    // Exact 4-way sender domain parity
    expect(
      slice.senderDomains.map((d) => [d.domainClass, d.count, d.shareOfSlicePct]),
    ).toEqual(
      realSnapshot.stage2RoutingDev.senderDomainClassification.map((d) => [
        d.domainClass,
        d.count,
        d.sharePct,
      ]),
    );
  });

  it("slices accurately by category (finance, legal, and uppercase HR scope label)", () => {
    const finSlice = selectEmailStage2CubeSlice(readyEmail, {
      category: "finance",
      priority: "all",
    });
    expect(finSlice.status).toBe("ready");
    if (finSlice.status !== "ready") return;

    expect(finSlice.isFiltered).toBe(true);
    expect(finSlice.isEmptySlice).toBe(false);
    expect(finSlice.totalEmails).toBe(48);
    expect(finSlice.highPriorityCount).toBe(24);
    expect(finSlice.highPriorityPct).toBe(50);
    expect(finSlice.attachmentCount).toBe(32);
    expect(finSlice.attachmentRatePct).toBe(66.67);
    expect(finSlice.byCategory).toHaveLength(1);
    expect(finSlice.byCategory[0]?.category).toBe("finance");

    const legalSlice = selectEmailStage2CubeSlice(readyEmail, {
      category: "legal",
      priority: "all",
    });
    expect(legalSlice.status).toBe("ready");
    if (legalSlice.status !== "ready") return;

    expect(legalSlice.totalEmails).toBe(40);
    expect(legalSlice.highPriorityCount).toBe(24);
    expect(legalSlice.highPriorityPct).toBe(60);
    expect(legalSlice.lowPriorityCount).toBe(0);
    expect(legalSlice.attachmentCount).toBe(24);

    const hrSlice = selectEmailStage2CubeSlice(readyEmail, {
      category: "hr",
      priority: "all",
    });
    expect(hrSlice.status).toBe("ready");
    if (hrSlice.status !== "ready") return;
    expect(hrSlice.scope.label).toBe("Filtered (HR)");
    expect(hrSlice.totalEmails).toBe(40);
  });

  it("slices accurately by priority (high) and cross-filters (finance+high, hr+high, spam+low)", () => {
    const highSlice = selectEmailStage2CubeSlice(readyEmail, {
      category: "all",
      priority: "high",
    });
    expect(highSlice.status).toBe("ready");
    if (highSlice.status !== "ready") return;

    expect(highSlice.totalEmails).toBe(80);
    expect(highSlice.attachmentCount).toBe(48);
    expect(highSlice.attachmentRatePct).toBe(60);
    expect(highSlice.byCategory.map((c) => c.category)).toEqual([
      "finance",
      "hr",
      "legal",
      "support",
    ]);

    const finHigh = selectEmailStage2CubeSlice(readyEmail, {
      category: "finance",
      priority: "high",
    });
    expect(finHigh.status).toBe("ready");
    if (finHigh.status !== "ready") return;
    expect(finHigh.totalEmails).toBe(24);
    expect(finHigh.attachmentCount).toBe(16);
    expect(finHigh.attachmentRatePct).toBe(66.67);

    const hrHigh = selectEmailStage2CubeSlice(readyEmail, {
      category: "hr",
      priority: "high",
    });
    expect(hrHigh.status).toBe("ready");
    if (hrHigh.status !== "ready") return;
    expect(hrHigh.scope.label).toBe("Filtered (HR · High Priority)");
    expect(hrHigh.totalEmails).toBe(16);

    const spamLow = selectEmailStage2CubeSlice(readyEmail, {
      category: "spam",
      priority: "low",
    });
    expect(spamLow.status).toBe("ready");
    if (spamLow.status !== "ready") return;
    expect(spamLow.totalEmails).toBe(28);
    expect(spamLow.attachmentCount).toBe(0);
    expect(spamLow.financePlusLegalShareOfSliceAttachmentsPct).toBeNull();
    expect(
      spamLow.senderDomains.find(
        (d) => d.domainClass === "Other Spam/Phishing Domains",
      )?.count,
    ).toBe(21);
    expect(
      spamLow.senderDomains.find((d) => d.domainClass === "Spoofed/BEC")?.count,
    ).toBe(7);
  });

  it.each([
    ["spam + high", { category: "spam", priority: "high" as const }],
    ["legal + low", { category: "legal", priority: "low" as const }],
  ])(
    "handles empty cube slices (%s) safely without NaN or misleading zero percentages",
    (_label, filter) => {
      const slice = selectEmailStage2CubeSlice(readyEmail, filter);
      expect(slice.status).toBe("ready");
      if (slice.status !== "ready") return;

      expect(slice.isFiltered).toBe(true);
      expect(slice.isEmptySlice).toBe(true);
      expect(slice.totalEmails).toBe(0);
      expect(slice.shareOfStage2Pct).toBe(0);
      expect(slice.highPriorityPct).toBeNull();
      expect(slice.attachmentRatePct).toBeNull();
      expect(slice.financePlusLegalShareOfSliceAttachmentsPct).toBeNull();
      expect(slice.byCategory).toEqual([]);
      expect(slice.sourceBreakdown).toEqual([]);
      for (const domain of slice.senderDomains) {
        expect(domain.count).toBe(0);
        expect(domain.shareOfSlicePct).toBeNull();
      }
      expect(JSON.stringify(slice)).not.toContain("NaN");
    },
  );
});

describe("emailSelectors — strict Stage 1 / Stage 2 separation, governance, and signal lift", () => {
  it("keeps Stage 1 (4,993) strictly separated from Stage 2 (300) and preserves BEC + near-duplicate integrity under active filters", () => {
    const kpis = selectEmailKpis(readyEmail, {
      category: "finance",
      priority: "high",
    });
    expect(kpis.status).toBe("ready");
    if (kpis.status !== "ready") return;

    // Sliceable Stage 2 KPIs respond to active filter
    expect(kpis.routedQueue.totalEmails).toBe(24);
    expect(kpis.routedQueue.stage2TotalEmails).toBe(300);
    expect(kpis.routedQueue.isLiveInboxTraffic).toBe(false);
    expect(kpis.attachmentRate.attachmentCount).toBe(16);
    expect(kpis.attachmentRate.isOcrWorkloadProof).toBe(false);

    // Full Stage 2 BEC KPI stays unaffected and strictly non-loss
    expect(kpis.becAttempts.isAffectedByFilter).toBe(false);
    expect(kpis.becAttempts.nonFilteredScopeLabel).toBe("Not filtered · Stage 2");
    expect(kpis.becAttempts.totalBecAttempts).toBe(7);
    expect(kpis.becAttempts.validatedSingleAmountBecTotalUsd).toBe(31850);
    expect(kpis.becAttempts.isConfirmedFinancialLoss).toBe(false);
    expect(kpis.becAttempts.isConfirmedSystemBlocked).toBe(false);

    // Full Stage 1 corpus KPI stays unaffected and reports near-duplicate overlaps honestly
    expect(kpis.spamCorpusRate.isAffectedByFilter).toBe(false);
    expect(kpis.spamCorpusRate.nonFilteredScopeLabel).toBe(
      "Not filtered · Stage 1",
    );
    expect(kpis.spamCorpusRate.stage1TotalEmails).toBe(4993);
    expect(kpis.spamCorpusRate.stage1TotalEmails).not.toBe(5293);
    expect(kpis.spamCorpusRate.stage1SpamPct).toBe(29.28);
    expect(kpis.spamCorpusRate.isLiveInboxTraffic).toBe(false);
    expect(kpis.spamCorpusRate.exactDuplicatesExcluded).toBe(0);
    expect(
      kpis.spamCorpusRate.whitespaceNormalizedNearDuplicateGroups,
    ).toBe(99);
    expect(kpis.spamCorpusRate.crossSplitNearDuplicateOverlapGroups).toBe(43);
  });

  it("exposes Legal/Support governance gap without leaking raw markdown filenames and preserves BEC cases", () => {
    const gov = selectEmailGovernanceAndBec(readyEmail);
    expect(gov.status).toBe("ready");
    if (gov.status !== "ready") return;

    expect(gov.isAffectedByFilter).toBe(false);
    expect(gov.coverageGap.legalPlusSupportHighPriorityCount).toBe(40);
    expect(gov.coverageGap.legalPlusSupportHighPrioritySharePct).toBe(50);
    expect(gov.coverageGap.uncoveredOperationalDepartments).toEqual([
      "legal",
      "support",
    ]);
    expect(gov.coverageGap.excludedAboveCeilingPolicyCount).toBe(4);
    expect(gov.coverageGap.publicGeneralDocs).toHaveLength(2);
    for (const doc of gov.coverageGap.publicGeneralDocs) {
      expect("fileName" in doc).toBe(false);
      expect(doc.classificationLevel).toBeLessThanOrEqual(2);
    }

    expect(gov.bec.isConfirmedFinancialLoss).toBe(false);
    expect(gov.bec.isConfirmedSystemBlocked).toBe(false);
    expect(gov.bec.cases).toHaveLength(7);
    expect(gov.bec.cases[0]?.emailId).toBe("dev_098");
    expect(gov.bec.cases[6]?.emailId).toBe("dev_272");
  });

  it("sorts Stage 1 signalLift descending with readable log10 scaling and handles null liftRatio safely", () => {
    const stage1 = selectEmailStage1Signals(readyEmail);
    expect(stage1.status).toBe("ready");
    if (stage1.status !== "ready") return;

    expect(stage1.scope).toEqual(EMAIL_STAGE1_SCOPE);
    expect(stage1.signalLift).toHaveLength(5);
    expect(stage1.signalLift[0]?.signalKey).toBe("pharmaKeywords");
    expect(stage1.signalLift[0]?.liftRatio).toBe(350.2);
    expect(stage1.signalLift[0]?.logScalePct).toBe(100);

    // Remaining 4 signals stay visually readable (> 15%) instead of crushed to ~0-2%
    for (const row of stage1.signalLift.slice(1)) {
      expect(row.logScalePct).toBeGreaterThan(15);
      expect(row.logScalePct).toBeLessThan(100);
    }

    expect(stage1.keywords.liftRankedTop15).toHaveLength(15);
    expect(stage1.keywords.zeroHamExclusiveIndicators).toHaveLength(5);

    // Synthetic null liftRatio edge case
    const syntheticWithNull: EmailAnalyticsSnapshot = {
      ...realSnapshot,
      stage1SpamCorpus: {
        ...realSnapshot.stage1SpamCorpus,
        signalLift: [
          ...realSnapshot.stage1SpamCorpus.signalLift,
          {
            signalKey: "syntheticNullSignal",
            label: "Synthetic Undefined Lift",
            regex: "test",
            note: "Zero-ham synthetic edge case",
            spamCount: 10,
            spamPct: 0.68,
            hamCount: 0,
            hamPct: 0,
            liftRatio: null,
          },
        ],
      },
    };
    const syntheticResult = selectEmailStage1Signals({
      status: "ready",
      data: syntheticWithNull,
    });
    expect(syntheticResult.status).toBe("ready");
    if (syntheticResult.status !== "ready") return;

    const last = syntheticResult.signalLift[syntheticResult.signalLift.length - 1];
    expect(last?.signalKey).toBe("syntheticNullSignal");
    expect(last?.liftRatio).toBeNull();
    expect(last?.logScalePct).toBe(0);
  });

  it("builds filter-aware evidence map preserving reported_signal for BEC and unavailable for all Phase 2 blocked insights", () => {
    const filteredEvidence = selectEmailEvidenceCatalog(readyEmail, {
      category: "finance",
      priority: "high",
    });
    expect(filteredEvidence.status).toBe("ready");
    if (filteredEvidence.status !== "ready") return;

    expect(filteredEvidence.activeScope.kind).toBe("filtered_slice");
    expect(filteredEvidence.byId["EML-S04"]?.scope.kind).toBe("filtered_slice");
    expect(filteredEvidence.byId["EML-S01"]?.scope).toEqual(EMAIL_STAGE1_SCOPE);
    expect(filteredEvidence.byId["EML-S08"]?.summaryValue).toContain(
      "0 rejected",
    );
    expect(filteredEvidence.byId["EML-S08"]?.summaryValue).toContain(
      "100% schema parity",
    );
    expect(filteredEvidence.byId["EML-A05"]?.valueType).toBe("reported_signal");
    expect(filteredEvidence.byId["EML-A05"]?.scope).toEqual(EMAIL_STAGE2_SCOPE);
    expect(filteredEvidence.byId["EML-V02"]?.summaryValue).toContain("40/80");

    for (const blockedId of [
      "EML-V03",
      "EML-V04",
      "EML-V05",
      "EML-V06A",
      "EML-V06B",
    ]) {
      expect(filteredEvidence.byId[blockedId]?.valueType).toBe("unavailable");
    }

    const emptyEvidence = selectEmailEvidenceCatalog(readyEmail, {
      category: "spam",
      priority: "high",
    });
    expect(emptyEvidence.status).toBe("ready");
    if (emptyEvidence.status !== "ready") return;
    expect(emptyEvidence.byId["EML-S04"]?.valueType).toBe("unavailable");
    expect(emptyEvidence.byId["EML-S05"]?.valueType).toBe("unavailable");
    expect(emptyEvidence.byId["EML-S06"]?.valueType).toBe("unavailable");
  });
});