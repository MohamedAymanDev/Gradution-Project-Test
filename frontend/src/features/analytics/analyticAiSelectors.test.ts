import { describe, expect, it } from "vitest";
import emailRaw from "../../../public/data/email-analytics.json?raw";
import financeRaw from "../../../public/data/finance-analytics.json?raw";
import hrRaw from "../../../public/data/hr-analytics.json?raw";
import { EmailAnalyticsSchema } from "./schemas/email.schema";
import { FinanceAnalyticsSchema } from "./schemas/finance.schema";
import { HrAnalyticsSchema } from "./schemas/hr.schema";
import { type InsightCatalogEntry } from "./schemas/common.schema";
import {
  EXPECTED_PHASE1_AI_IDS,
  EXPECTED_PHASE2_BLOCKED_AI_IDS,
  roundHalfUp2,
  selectPhase1AnalyticAiCards,
  selectPhase2BlockedAiCatalog,
  simulateFinanceWhatIf,
} from "./selectors/analyticAiSelectors";
import { roundHalfUp2 as executiveRoundHalfUp2 } from "./selectors/executiveSelectors";
import { type AnalyticsBundle } from "./services/analyticsLoader";

function buildReadyBundle(): AnalyticsBundle {
  return {
    finance: {
      status: "ready",
      data: FinanceAnalyticsSchema.parse(JSON.parse(financeRaw)),
    },
    email: {
      status: "ready",
      data: EmailAnalyticsSchema.parse(JSON.parse(emailRaw)),
    },
    hr: {
      status: "ready",
      data: HrAnalyticsSchema.parse(JSON.parse(hrRaw)),
    },
  };
}

describe("Phase 1 Analytic AI Selectors (Grounded Evidence + FIN-V13)", () => {
  it("discovers all 11 expected Phase 1 AI cards dynamically with grounded catalog metadata", () => {
    const bundle = buildReadyBundle();
    const result = selectPhase1AnalyticAiCards(bundle);

    const expectedAll = [
      ...EXPECTED_PHASE1_AI_IDS.finance,
      ...EXPECTED_PHASE1_AI_IDS.email,
      ...EXPECTED_PHASE1_AI_IDS.hr,
    ];

    expect(result.status).toBe("complete");
    expect(result.disclosureNote).toBeNull();
    expect(result.cards.map((c) => c.id).sort()).toEqual([...expectedAll].sort());
    expect(result.integrity.missingExpectedPhase1Ids).toEqual([]);
    expect(result.integrity.duplicateIdsAcrossCatalogs).toEqual([]);
    expect(result.integrity.unmappedPhase1AiIds).toEqual([]);
    expect(result.integrity.uninspectedDepartments).toEqual([]);

    for (const card of result.cards) {
      expect(card.status).toBe("ready");
      if (card.status === "ready") {
        expect(card.metadata.presentation_target).toBe("AI");
        expect(card.metadata.implementation_phase).toBe("Phase 1");
        expect(card.metadata.limitations.length).toBeGreaterThan(0);
        expect(card.metadata.evidence_source.length).toBeGreaterThan(0);
        expect(card.metadata.calculation_method.length).toBeGreaterThan(0);
      }
    }
  });

  it("shares a single roundHalfUp2 implementation and preserves exact catalog metadata (including HR-A06 Partial) & grounded snapshot payloads", () => {
    expect(Object.is(roundHalfUp2, executiveRoundHalfUp2)).toBe(true);

    const bundle = buildReadyBundle();
    if (
      bundle.finance.status !== "ready" ||
      bundle.email.status !== "ready" ||
      bundle.hr.status !== "ready"
    ) {
      throw new Error("Expected ready snapshots");
    }

    const catalogById = new Map<string, InsightCatalogEntry>();
    for (const entry of [
      ...bundle.finance.data.insightCatalog,
      ...bundle.email.data.insightCatalog,
      ...bundle.hr.data.insightCatalog,
    ]) {
      catalogById.set(entry.id, entry);
    }

    const p1 = selectPhase1AnalyticAiCards(bundle);
    expect(p1.cards).toHaveLength(11);

    // Metadata equality against original source catalog entries for all 11 Phase 1 AI cards
    for (const card of p1.cards) {
      expect(card.metadata).toEqual(catalogById.get(card.id));
    }

    // HR-A06 specifically retains data_readiness === "Partial" (never upgraded to Ready)
    const hrA06 = p1.cards.find((c) => c.id === "HR-A06");
    expect(hrA06?.status).toBe("ready");
    expect(hrA06?.metadata?.data_readiness).toBe("Partial");

    // Concrete evidence payload assertions against verified snapshot values
    const finA09 = p1.cards.find((c) => c.id === "FIN-A09");
    if (finA09?.status === "ready" && finA09.payload.kind === "FIN-A09") {
      expect(finA09.payload.weightedAvgUnitPrice).toBe(10.57);
      expect(finA09.payload.medianUnitPrice).toBe(10.61);
      expect(finA09.payload.top20BySpend).toHaveLength(20);
      expect(finA09.payload.top20BySpend[0]?.productId).toBe(164);
    } else {
      throw new Error("Expected ready FIN-A09 payload");
    }

    const finA12 = p1.cards.find((c) => c.id === "FIN-A12");
    if (finA12?.status === "ready" && finA12.payload.kind === "FIN-A12") {
      expect(finA12.payload.investigation.globalUnitPriceFlaggedCount).toBe(906);
      expect(finA12.payload.investigation.withinProductOutlierCount).toBe(896);
      expect(finA12.payload.investigation.withinVendorProductOutlierCount).toBe(495);
    } else {
      throw new Error("Expected ready FIN-A12 payload");
    }

    const finV13 = p1.cards.find((c) => c.id === "FIN-V13");
    if (finV13?.status === "ready" && finV13.payload.kind === "FIN-V13") {
      expect(finV13.payload.baselines.totalSpend).toBe(529182.36);
      expect(finV13.payload.baselines.topVendorName).toBe("Luxor Furniture");
      expect(finV13.payload.defaultSimulation.projectedSpend).toBe(529182.36);
      expect(finV13.payload.defaultSimulation.deltaUsd).toBe(0);
    } else {
      throw new Error("Expected ready FIN-V13 payload");
    }

    const emlS03 = p1.cards.find((c) => c.id === "EML-S03");
    if (emlS03?.status === "ready" && emlS03.payload.kind === "EML-S03") {
      expect(emlS03.payload.lengthDistribution.charLength.ham.count).toBe(3531);
      expect(emlS03.payload.lengthDistribution.charLength.spam.count).toBe(1462);
    } else {
      throw new Error("Expected ready EML-S03 payload");
    }

    const emlA06 = p1.cards.find((c) => c.id === "EML-A06");
    if (emlA06?.status === "ready" && emlA06.payload.kind === "EML-A06") {
      expect(emlA06.payload.externalThreatDomains).toHaveLength(4);
      expect(emlA06.payload.externalThreatDomains[0]?.isBecSpoofing).toBe(true);
    } else {
      throw new Error("Expected ready EML-A06 payload");
    }

    const emlA07 = p1.cards.find((c) => c.id === "EML-A07");
    if (emlA07?.status === "ready" && emlA07.payload.kind === "EML-A07") {
      expect(emlA07.payload.templateDiversityAudit).toHaveLength(7);
    } else {
      throw new Error("Expected ready EML-A07 payload");
    }

    const emlV01 = p1.cards.find((c) => c.id === "EML-V01");
    if (emlV01?.status === "ready" && emlV01.payload.kind === "EML-V01") {
      expect(emlV01.payload.benchmark.numeratorUsd).toBe(31850);
      expect(emlV01.payload.benchmark.denominatorUsd).toBe(23510.26);
      expect(emlV01.payload.benchmark.ratioPct).toBe(135.47);
    } else {
      throw new Error("Expected ready EML-V01 payload");
    }

    const hrS04 = p1.cards.find((c) => c.id === "HR-S04");
    if (hrS04?.status === "ready" && hrS04.payload.kind === "HR-S04") {
      expect(hrS04.payload.cohortAttribution).toHaveLength(3);
      expect(hrS04.payload.cohortAttribution[0]?.cvCount).toBe(1200);
    } else {
      throw new Error("Expected ready HR-S04 payload");
    }

    const hrA04 = p1.cards.find((c) => c.id === "HR-A04");
    if (hrA04?.status === "ready" && hrA04.payload.kind === "HR-A04") {
      expect(hrA04.payload.top20SkillCoOccurrences).toHaveLength(20);
      expect(hrA04.payload.top20SkillCoOccurrences[0]?.coOccurrenceCvCount).toBe(800);
    } else {
      throw new Error("Expected ready HR-A04 payload");
    }

    if (hrA06?.status === "ready" && hrA06.payload.kind === "HR-A06") {
      expect(hrA06.payload.recruitmentWorkflowSignals.isLiveOperationalMetric).toBe(false);
      expect(hrA06.payload.recruitmentWorkflowSignals.slaStatus).toBe(
        "Not Measurable — No Timestamps",
      );
      expect(hrA06.payload.recruitmentWorkflowSignals.applicationEmailsDetected).toBe(8);
    } else {
      throw new Error("Expected ready HR-A06 payload");
    }

    const hrA07 = p1.cards.find((c) => c.id === "HR-A07");
    if (hrA07?.status === "ready" && hrA07.payload.kind === "HR-A07") {
      expect(hrA07.payload.templateDiversityAudit).toHaveLength(5);
      expect(hrA07.payload.identityCollisionsAggregateOnly.duplicateNameExtraRows).toBe(78);
    } else {
      throw new Error("Expected ready HR-A07 payload");
    }

    // Phase 2 Blocked AI metadata equality
    const p2 = selectPhase2BlockedAiCatalog(bundle);
    for (const item of p2.items) {
      expect(item.metadata).toEqual(catalogById.get(item.id));
    }
  });

  it("reports missing expected IDs and duplicate IDs across catalogs without fabricating or duplicating cards", () => {
    const bundle = buildReadyBundle();
    if (bundle.finance.status !== "ready" || bundle.email.status !== "ready") {
      throw new Error("Expected ready snapshots");
    }

    // Remove FIN-A09 from Finance catalog and duplicate FIN-A12 into Email catalog
    const finA12 = bundle.finance.data.insightCatalog.find((x) => x.id === "FIN-A12")!;
    const mutatedBundle: AnalyticsBundle = {
      ...bundle,
      finance: {
        status: "ready",
        data: {
          ...bundle.finance.data,
          insightCatalog: bundle.finance.data.insightCatalog.filter(
            (x) => x.id !== "FIN-A09",
          ),
        },
      },
      email: {
        status: "ready",
        data: {
          ...bundle.email.data,
          insightCatalog: [...bundle.email.data.insightCatalog, finA12],
        },
      },
    };

    const result = selectPhase1AnalyticAiCards(mutatedBundle);
    expect(result.integrity.missingExpectedPhase1Ids).toEqual(["FIN-A09"]);
    expect(result.integrity.duplicateIdsAcrossCatalogs).toContain("FIN-A12");
    expect(result.integrity.unmappedPhase1AiIds).toEqual([]);
    expect(result.cards.some((c) => c.id === "FIN-A09")).toBe(false);

    // At most one card per ID: first valid Finance FIN-A12 card is preserved
    const finA12Cards = result.cards.filter((c) => c.id === "FIN-A12");
    expect(finA12Cards).toHaveLength(1);
    expect(finA12Cards[0]?.department).toBe("finance");
    expect(finA12Cards[0]?.status).toBe("ready");
    expect(new Set(result.cards.map((c) => c.id)).size).toBe(result.cards.length);
  });

  it("deduplicates within-catalog duplicates and prevents a duplicate non-AI/Phase-2 entry from suppressing a valid Phase 1 AI card", () => {
    const bundle = buildReadyBundle();
    if (bundle.finance.status !== "ready") {
      throw new Error("Expected ready finance snapshot");
    }

    const finA09 = bundle.finance.data.insightCatalog.find((x) => x.id === "FIN-A09")!;
    const finA12 = bundle.finance.data.insightCatalog.find((x) => x.id === "FIN-A12")!;

    // Prepend a non-AI/Phase-2 entry sharing ID "FIN-A09", and append a second Phase 1 AI copy of "FIN-A12"
    const nonAiCollisionForFinA09: InsightCatalogEntry = {
      ...finA09,
      name: "Non-AI Duplicate Dashboard Entry",
      implementation_phase: "Phase 2",
      presentation_target: "Dashboard",
    };
    const alteredSecondFinA12: InsightCatalogEntry = {
      ...finA12,
      name: "Second Duplicate FIN-A12 Copy",
    };

    const mutatedBundle: AnalyticsBundle = {
      ...bundle,
      finance: {
        status: "ready",
        data: {
          ...bundle.finance.data,
          insightCatalog: [
            nonAiCollisionForFinA09,
            ...bundle.finance.data.insightCatalog,
            alteredSecondFinA12,
          ],
        },
      },
    };

    const result = selectPhase1AnalyticAiCards(mutatedBundle);
    expect(result.integrity.duplicateIdsAcrossCatalogs).toEqual(
      expect.arrayContaining(["FIN-A09", "FIN-A12"]),
    );
    expect(result.integrity.missingExpectedPhase1Ids).toEqual([]);

    // Valid Phase 1 AI FIN-A09 card MUST NOT be suppressed by the preceding non-AI collision
    const emittedFinA09 = result.cards.filter((c) => c.id === "FIN-A09");
    expect(emittedFinA09).toHaveLength(1);
    expect(emittedFinA09[0]?.status).toBe("ready");
    expect(emittedFinA09[0]?.metadata).toEqual(finA09);

    // First valid FIN-A12 card is preserved; second copy is not emitted
    const emittedFinA12 = result.cards.filter((c) => c.id === "FIN-A12");
    expect(emittedFinA12).toHaveLength(1);
    expect(emittedFinA12[0]?.metadata?.name).toBe(finA12.name);
    expect(result.cards).toHaveLength(11);
  });

  it("discovers Phase 2 Blocked AI catalog using strict AND semantics (excludes Dashboard/Both)", () => {
    const bundle = buildReadyBundle();
    const blocked = selectPhase2BlockedAiCatalog(bundle);

    const expectedBlocked = [
      ...EXPECTED_PHASE2_BLOCKED_AI_IDS.finance,
      ...EXPECTED_PHASE2_BLOCKED_AI_IDS.email,
      ...EXPECTED_PHASE2_BLOCKED_AI_IDS.hr,
    ];

    expect(blocked.status).toBe("complete");
    expect(blocked.disclosureNote).toBeNull();
    expect(blocked.items.map((x) => x.id).sort()).toEqual([...expectedBlocked].sort());

    // Ensure Dashboard/Both blocked items (e.g., FIN-V17, EML-V04, HR-V04) are NOT included
    const ids = new Set(blocked.items.map((x) => x.id));
    expect(ids.has("FIN-V17")).toBe(false);
    expect(ids.has("EML-V04")).toBe(false);
    expect(ids.has("HR-V04")).toBe(false);
  });

  it("isolates HR failure: Finance, Email, and EML-V01 remain ready while HR is disclosed as uninspected", () => {
    const bundle = buildReadyBundle();
    const hrFailed: AnalyticsBundle = {
      ...bundle,
      hr: { status: "error", message: "HR analytics snapshot is currently unavailable." },
    };

    const p1 = selectPhase1AnalyticAiCards(hrFailed);
    expect(p1.status).toBe("partial");
    expect(p1.disclosureNote).toContain("hr");
    expect(p1.integrity.uninspectedDepartments).toEqual(["hr"]);
    expect(p1.integrity.missingExpectedPhase1Ids).toEqual([]);
    const emlV01 = p1.cards.find((c) => c.id === "EML-V01");
    expect(emlV01?.status).toBe("ready");
    expect(p1.cards.filter((c) => c.department === "finance").every((c) => c.status === "ready")).toBe(true);
    expect(p1.cards.filter((c) => c.department === "hr")).toHaveLength(0);

    const p2 = selectPhase2BlockedAiCatalog(hrFailed);
    expect(p2.status).toBe("partial");
    expect(p2.uninspectedDepartments).toEqual(["hr"]);
    expect(p2.disclosureNote).toContain("hr");
  });

  it("isolates Finance failure: EML-V01 becomes unavailable, Email/HR cards remain ready, no fabricated zeros", () => {
    const bundle = buildReadyBundle();
    const finFailed: AnalyticsBundle = {
      ...bundle,
      finance: {
        status: "error",
        message: "Finance analytics snapshot is currently unavailable.",
      },
    };

    const p1 = selectPhase1AnalyticAiCards(finFailed);
    expect(p1.status).toBe("partial");
    expect(p1.disclosureNote).toContain("finance");
    expect(p1.integrity.uninspectedDepartments).toEqual(["finance"]);
    expect(p1.integrity.missingExpectedPhase1Ids).toEqual([]);

    const emlV01 = p1.cards.find((c) => c.id === "EML-V01");
    expect(emlV01?.status).toBe("unavailable");
    expect(p1.cards.find((c) => c.id === "EML-S03")?.status).toBe("ready");
    expect(p1.cards.find((c) => c.id === "HR-S04")?.status).toBe("ready");
  });

  it("handles all-modules failure safely for both Phase 1 Analytic AI and Phase 2 blocked catalogs", () => {
    const allFailed: AnalyticsBundle = {
      finance: { status: "error", message: "Unavailable" },
      email: { status: "error", message: "Unavailable" },
      hr: { status: "error", message: "Unavailable" },
    };

    const p1 = selectPhase1AnalyticAiCards(allFailed);
    expect(p1.status).toBe("unavailable");
    expect(p1.cards).toEqual([]);
    expect(p1.integrity.uninspectedDepartments).toEqual(["finance", "email", "hr"]);
    expect(p1.integrity.missingExpectedPhase1Ids).toEqual([]);
    expect(p1.disclosureNote).toBeTruthy();

    const p2 = selectPhase2BlockedAiCatalog(allFailed);
    expect(p2.status).toBe("unavailable");
    expect(p2.items).toEqual([]);
    expect(p2.uninspectedDepartments).toEqual(["finance", "email", "hr"]);
    expect(p2.disclosureNote).toBeTruthy();
  });

  describe("FIN-V13 simulateFinanceWhatIf", () => {
    it("returns exact baseline totalSpend and deltaUsd === 0 for (0, 0, 0) without mutating inputs", () => {
      const bundle = buildReadyBundle();
      if (bundle.finance.status !== "ready") throw new Error("Expected ready finance");
      const baselines = bundle.finance.data.whatIfBaselines;
      const snapshotBefore = JSON.stringify(baselines);

      const res = simulateFinanceWhatIf(baselines, {
        unitPriceDeltaPct: 0,
        qtyDeltaPct: 0,
        topVendorDiscountPct: 0,
      });

      expect(res.status).toBe("ok");
      if (res.status === "ok") {
        expect(res.projectedSpend).toBe(baselines.totalSpend);
        expect(res.deltaUsd).toBe(0);
        expect(res.topVendorSavings).toBe(0);
      }
      expect(JSON.stringify(baselines)).toBe(snapshotBefore);
    });

    it("computes positive/negative scenarios deterministically with roundHalfUp2 and keeps topVendorSavings independent", () => {
      const bundle = buildReadyBundle();
      if (bundle.finance.status !== "ready") throw new Error("Expected ready finance");
      const baselines = bundle.finance.data.whatIfBaselines;

      const noDiscount = simulateFinanceWhatIf(baselines, {
        unitPriceDeltaPct: 10,
        qtyDeltaPct: -5,
        topVendorDiscountPct: 0,
      });
      const withDiscount = simulateFinanceWhatIf(baselines, {
        unitPriceDeltaPct: 10,
        qtyDeltaPct: -5,
        topVendorDiscountPct: 15,
      });

      expect(noDiscount.status).toBe("ok");
      expect(withDiscount.status).toBe("ok");
      if (noDiscount.status === "ok" && withDiscount.status === "ok") {
        const expectedProjected = roundHalfUp2(baselines.totalSpend * 1.1 * 0.95);
        expect(noDiscount.projectedSpend).toBe(expectedProjected);
        // Discount independence: topVendorDiscountPct MUST NOT alter projectedSpend
        expect(withDiscount.projectedSpend).toBe(noDiscount.projectedSpend);
        expect(withDiscount.deltaUsd).toBe(noDiscount.deltaUsd);
        expect(withDiscount.topVendorSavings).toBe(
          roundHalfUp2(baselines.topVendorSpend * 0.15),
        );
      }
    });

    it("accepts boundary values and rejects out-of-range, NaN, Infinity, and invalid baselines", () => {
      const bundle = buildReadyBundle();
      if (bundle.finance.status !== "ready") throw new Error("Expected ready finance");
      const baselines = bundle.finance.data.whatIfBaselines;

      expect(
        simulateFinanceWhatIf(baselines, {
          unitPriceDeltaPct: -50,
          qtyDeltaPct: 50,
          topVendorDiscountPct: 50,
        }).status,
      ).toBe("ok");

      expect(
        simulateFinanceWhatIf(baselines, {
          unitPriceDeltaPct: 50.01,
          qtyDeltaPct: 0,
          topVendorDiscountPct: 0,
        }).status,
      ).toBe("invalid_input");

      expect(
        simulateFinanceWhatIf(baselines, {
          unitPriceDeltaPct: Number.NaN,
          qtyDeltaPct: 0,
          topVendorDiscountPct: 0,
        }).status,
      ).toBe("invalid_input");

      expect(
        simulateFinanceWhatIf(baselines, {
          unitPriceDeltaPct: 0,
          qtyDeltaPct: Number.POSITIVE_INFINITY,
          topVendorDiscountPct: 0,
        }).status,
      ).toBe("invalid_input");

      expect(
        simulateFinanceWhatIf(baselines, {
          unitPriceDeltaPct: 0,
          qtyDeltaPct: 0,
          topVendorDiscountPct: -1,
        }).status,
      ).toBe("invalid_input");

      expect(
        simulateFinanceWhatIf(
          { ...baselines, totalSpend: -100 },
          { unitPriceDeltaPct: 0, qtyDeltaPct: 0, topVendorDiscountPct: 0 },
        ).status,
      ).toBe("invalid_baseline");

      // Logically impossible subset baselines: topVendorSpend > totalSpend and top5ProductsSpend > totalSpend
      const impossibleVendor = simulateFinanceWhatIf(
        { ...baselines, topVendorSpend: baselines.totalSpend + 0.01 },
        { unitPriceDeltaPct: 0, qtyDeltaPct: 0, topVendorDiscountPct: 0 },
      );
      expect(impossibleVendor.status).toBe("invalid_baseline");

      const impossibleTop5Products = simulateFinanceWhatIf(
        { ...baselines, top5ProductsSpend: baselines.totalSpend + 1 },
        { unitPriceDeltaPct: 0, qtyDeltaPct: 0, topVendorDiscountPct: 0 },
      );
      expect(impossibleTop5Products.status).toBe("invalid_baseline");
    });
  });
});
