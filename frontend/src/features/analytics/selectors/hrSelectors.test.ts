import { describe, expect, it } from "vitest";
import rawHrAnalyticsJson from "../../../../public/data/hr-analytics.json?raw";
import { type AnalyticsResult } from "../schemas/common.schema";
import {
  HrAnalyticsSchema,
  type HrAnalyticsSnapshot,
} from "../schemas/hr.schema";
import {
  DEFAULT_HR_FILTER,
  HR_CROSS_DOMAIN_SCOPE,
  HR_EMAIL_DEV_SCOPE,
  HR_RESUME_CORPUS_SCOPE,
  formatHrLayoutFamilyLabel,
  selectHrCubeSlice,
  selectHrEmailAndGovernance,
  selectHrEvidenceCatalog,
  selectHrFilterOptions,
  selectHrKpis,
  selectHrQualificationsAndDensity,
  selectHrSkillsAndRubric,
} from "./hrSelectors";

function loadRealHrSnapshot(): HrAnalyticsSnapshot {
  return HrAnalyticsSchema.parse(JSON.parse(rawHrAnalyticsJson));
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

const realSnapshot = deepFreeze(loadRealHrSnapshot());
const readyHr: AnalyticsResult<HrAnalyticsSnapshot> = {
  status: "ready",
  data: realSnapshot,
};
const errorHr: AnalyticsResult<HrAnalyticsSnapshot> = {
  status: "error",
  message: "Failed to load hr-analytics.json",
};

describe("hrSelectors — error propagation, formatting, and filter options", () => {
  it("propagates error results cleanly across all selectors without crashing", () => {
    expect(selectHrFilterOptions(errorHr)).toEqual(errorHr);
    expect(selectHrCubeSlice(errorHr)).toEqual(errorHr);
    expect(selectHrKpis(errorHr)).toEqual(errorHr);
    expect(selectHrSkillsAndRubric(errorHr)).toEqual(errorHr);
    expect(selectHrEmailAndGovernance(errorHr)).toEqual(errorHr);
    expect(selectHrQualificationsAndDensity(errorHr)).toEqual(errorHr);
    expect(selectHrEvidenceCatalog(errorHr)).toEqual(errorHr);
  });

  it("derives deduplicated ordered cohorts and sorted skill buckets dynamically from snapshot", () => {
    const options = selectHrFilterOptions(readyHr);
    expect(options.status).toBe("ready");
    if (options.status !== "ready") return;

    expect(options.cohorts).toEqual([
      "International Synthetic Cohort",
      "Egypt Synthetic Cohort",
      "Real Kaggle Cohort (Location Unavailable)",
    ]);
    expect(options.skillCountBuckets).toEqual([
      "1-10",
      "11-30",
      "31-50",
      "51+",
    ]);
  });

  it("formats layout families into human-readable labels without snake_case", () => {
    expect(formatHrLayoutFamilyLabel("template_1_to_6")).toBe("Template 1–6");
    expect(formatHrLayoutFamilyLabel("undergrad_2page")).toBe(
      "Undergrad 2-Page",
    );
    expect(formatHrLayoutFamilyLabel("dense_tech_2page")).toBe(
      "Dense Tech 2-Page",
    );
    expect(formatHrLayoutFamilyLabel("enhancv_2col")).toBe("Enhancv 2-Column");
    expect(formatHrLayoutFamilyLabel("real_kaggle")).toBe("Real Kaggle");
  });
});

describe("hrSelectors — Resume cube parity, weighted readiness guard, filtering, and empty-slice safety", () => {
  it("matches snapshot.overview and layoutFamilies exactly when unfiltered and proves 1:1 layoutFamily-to-cohort mapping", () => {
    // Prove every layoutFamily in the real cube belongs to exactly one cohortOrigin
    const cohortsByLayout = new Map<string, Set<string>>();
    for (const row of realSnapshot.cube) {
      const set = cohortsByLayout.get(row.layoutFamily) ?? new Set<string>();
      set.add(row.cohortOrigin);
      cohortsByLayout.set(row.layoutFamily, set);
    }
    for (const cohorts of cohortsByLayout.values()) {
      expect(cohorts.size).toBe(1);
    }

    const slice = selectHrCubeSlice(readyHr, DEFAULT_HR_FILTER);
    expect(slice.status).toBe("ready");
    if (slice.status !== "ready") return;

    expect(slice.isFiltered).toBe(false);
    expect(slice.isEmptySlice).toBe(false);
    expect(slice.isLiveEmployeeOrAtsData).toBe(false);
    expect(slice.hasTimestamps).toBe(false);
    expect(slice.scope).toEqual(HR_RESUME_CORPUS_SCOPE);

    expect(slice.totalCvs).toBe(2050);
    expect(slice.corpusTotalCvs).toBe(2050);
    expect(slice.shareOfCorpusPct).toBe(100);
    expect(slice.completeRubricCount).toBe(2000);
    expect(slice.incompleteRubricCount).toBe(50);
    expect(slice.completeRubricPct).toBe(97.56);
    expect(slice.weightedFieldReadinessPct).toBe(99.31);

    expect(
      slice.byLayoutFamily.map((f) => [
        f.layoutFamily,
        f.cvCount,
        f.completeRubricCount,
        f.weightedFieldReadinessPct,
      ]),
    ).toEqual(
      realSnapshot.resumeCorpus.layoutFamilies.map((f) => [
        f.layoutFamily,
        f.cvCount,
        f.completeRubricCount,
        f.weightedFieldReadinessPct,
      ]),
    );

    expect(slice.skillBuckets.map((b) => [b.bucket, b.cvCount])).toEqual([
      ["1-10", 1206],
      ["11-30", 523],
      ["31-50", 163],
      ["51+", 158],
    ]);
  });

  it("computes exact CV-count-weighted readiness on cohort-only filters (including Real Kaggle 0% complete / 71.6% weighted)", () => {
    const kaggle = selectHrCubeSlice(readyHr, {
      cohortOrigin: "Real Kaggle Cohort (Location Unavailable)",
      skillCountBucket: "all",
    });
    expect(kaggle.status).toBe("ready");
    if (kaggle.status !== "ready") return;

    expect(kaggle.isFiltered).toBe(true);
    expect(kaggle.isEmptySlice).toBe(false);
    expect(kaggle.totalCvs).toBe(50);
    expect(kaggle.shareOfCorpusPct).toBe(2.44);
    expect(kaggle.completeRubricCount).toBe(0);
    expect(kaggle.incompleteRubricCount).toBe(50);
    expect(kaggle.completeRubricPct).toBe(0);
    expect(kaggle.weightedFieldReadinessPct).toBe(71.6);

    const kpis = selectHrKpis(readyHr, {
      cohortOrigin: "Real Kaggle Cohort (Location Unavailable)",
      skillCountBucket: "all",
    });
    expect(kpis.status).toBe("ready");
    if (kpis.status !== "ready") return;
    expect(kpis.rubricReadiness.isPartialOnlySlice).toBe(true);
    expect(kpis.rubricReadiness.weightedFieldReadinessPct).toBe(71.6);

    const egypt = selectHrCubeSlice(readyHr, {
      cohortOrigin: "Egypt Synthetic Cohort",
      skillCountBucket: "all",
    });
    expect(egypt.status).toBe("ready");
    if (egypt.status !== "ready") return;
    expect(egypt.totalCvs).toBe(800);
    expect(egypt.completeRubricPct).toBe(100);
    expect(egypt.weightedFieldReadinessPct).toBe(100);
    expect(egypt.byLayoutFamily.map((f) => f.layoutFamily)).toEqual([
      "undergrad_2page",
      "dense_tech_2page",
    ]);
  });

  it("sets weightedFieldReadinessPct to null when filtering by skill density or when a family is only partially present (fail-closed guard)", () => {
    const bucketOnly = selectHrCubeSlice(readyHr, {
      cohortOrigin: "all",
      skillCountBucket: "11-30",
    });
    expect(bucketOnly.status).toBe("ready");
    if (bucketOnly.status !== "ready") return;

    expect(bucketOnly.totalCvs).toBe(523);
    expect(bucketOnly.completeRubricCount).toBe(500);
    expect(bucketOnly.incompleteRubricCount).toBe(23);
    expect(bucketOnly.completeRubricPct).toBe(95.6);
    expect(bucketOnly.weightedFieldReadinessPct).toBeNull();
    for (const row of bucketOnly.byLayoutFamily) {
      expect(row.weightedFieldReadinessPct).toBeNull();
    }

    const kaggleBucket = selectHrCubeSlice(readyHr, {
      cohortOrigin: "Real Kaggle Cohort (Location Unavailable)",
      skillCountBucket: "11-30",
    });
    expect(kaggleBucket.status).toBe("ready");
    if (kaggleBucket.status !== "ready") return;
    expect(kaggleBucket.totalCvs).toBe(23);
    expect(kaggleBucket.completeRubricPct).toBe(0);
    expect(kaggleBucket.weightedFieldReadinessPct).toBeNull();

    // Defensive guard: if a layoutFamily were ever split across two cohorts, cohort-only filtering
    // must NOT extrapolate the full-family weighted readiness onto a partial family subset.
    const expectedCohortACount = realSnapshot.cube
      .filter((row) => row.layoutFamily === "enhancv_2col")
      .reduce((sum, row) => sum + Math.floor(row.cvCount / 2), 0);

    const syntheticSplitSnapshot: HrAnalyticsSnapshot = {
      ...realSnapshot,
      cube: realSnapshot.cube.flatMap((row) => {
        if (row.layoutFamily !== "enhancv_2col") return [row];
        const splitCount = Math.floor(row.cvCount / 2);
        return [
          { ...row, cohortOrigin: "Cohort A", cvCount: splitCount },
          { ...row, cohortOrigin: "Cohort B", cvCount: row.cvCount - splitCount },
        ];
      }),
    };
    const partialFamilySlice = selectHrCubeSlice(
      { status: "ready", data: syntheticSplitSnapshot },
      { cohortOrigin: "Cohort A", skillCountBucket: "all" },
    );
    expect(partialFamilySlice.status).toBe("ready");
    if (partialFamilySlice.status !== "ready") return;
    expect(partialFamilySlice.totalCvs).toBe(expectedCohortACount);
    expect(partialFamilySlice.weightedFieldReadinessPct).toBeNull();
    expect(
      partialFamilySlice.byLayoutFamily[0]?.weightedFieldReadinessPct,
    ).toBeNull();
  });

  it.each([
    [
      "Egypt Synthetic + 1-10",
      { cohortOrigin: "Egypt Synthetic Cohort", skillCountBucket: "1-10" },
    ],
    [
      "International Synthetic + 51+",
      {
        cohortOrigin: "International Synthetic Cohort",
        skillCountBucket: "51+",
      },
    ],
  ])(
    "handles empty cube slices (%s) safely with 0% corpus share, null slice-denominator rates, and zero NaN",
    (_label, filter) => {
      const slice = selectHrCubeSlice(readyHr, filter);
      expect(slice.status).toBe("ready");
      if (slice.status !== "ready") return;

      expect(slice.isFiltered).toBe(true);
      expect(slice.isEmptySlice).toBe(true);
      expect(slice.totalCvs).toBe(0);
      expect(slice.shareOfCorpusPct).toBe(0);
      expect(slice.completeRubricPct).toBeNull();
      expect(slice.weightedFieldReadinessPct).toBeNull();
      expect(slice.byLayoutFamily).toEqual([]);
      expect(slice.skillBuckets).toEqual([]);
      expect(JSON.stringify(slice)).not.toContain("NaN");
    },
  );
});

describe("hrSelectors — dataset separation, skills/rubric, governance privacy, and evidence catalog", () => {
  it("strictly separates Resume Corpus (2,050) from HR Email Dev Queue (40) under active filters", () => {
    const kpis = selectHrKpis(readyHr, {
      cohortOrigin: "Egypt Synthetic Cohort",
      skillCountBucket: "31-50",
    });
    expect(kpis.status).toBe("ready");
    if (kpis.status !== "ready") return;

    expect(kpis.resumeCorpus.totalCvs).toBe(150);
    expect(kpis.resumeCorpus.corpusTotalCvs).toBe(2050);
    expect(kpis.resumeCorpus.corpusTotalCvs).not.toBe(2090);
    expect(kpis.resumeCorpus.isLiveEmployeeOrAtsData).toBe(false);
    expect(kpis.rubricReadiness.isJobMatchScore).toBe(false);
    expect(kpis.rubricReadiness.weightedFieldReadinessPct).toBeNull();

    // Unfiltered full-corpus skill KPI
    expect(kpis.topNormalizedSkill.isAffectedByFilter).toBe(false);
    expect(kpis.topNormalizedSkill.nonFilteredScopeLabel).toBe(
      "Not filtered · Resume Corpus",
    );
    expect(kpis.topNormalizedSkill.skill).toBe("Python");
    expect(kpis.topNormalizedSkill.cvCount).toBe(912);
    expect(kpis.topNormalizedSkill.didTop20RankingChangeAfterRepair).toBe(
      false,
    );

    // Unfiltered HR Email Dev Queue KPI
    expect(kpis.hrEmailDevQueue.isAffectedByFilter).toBe(false);
    expect(kpis.hrEmailDevQueue.nonFilteredScopeLabel).toBe(
      "Not filtered · Dev Emails",
    );
    expect(kpis.hrEmailDevQueue.totalHrEmails).toBe(40);
    expect(kpis.hrEmailDevQueue.highPriorityCount).toBe(16);
    expect(kpis.hrEmailDevQueue.attachmentRatePct).toBe(40);
    expect(kpis.hrEmailDevQueue.isLiveHrOperations).toBe(false);
    expect(kpis.hrEmailDevQueue.hasTimestamps).toBe(false);
  });

  it("exposes Band 2 skills normalization audit and 8 rubric field-presence rows without claiming JD match", () => {
    const data = selectHrSkillsAndRubric(readyHr);
    expect(data.status).toBe("ready");
    if (data.status !== "ready") return;

    expect(data.skills.top20).toHaveLength(20);
    expect(data.skills.didTop20RankingChangeAfterRepair).toBe(false);
    expect(data.skills.normalizationAudit.cvsWithBrokenParenthesisTokens).toBe(
      462,
    );
    expect(data.skills.normalizationAudit.cvsWithWithinCvDuplicateSkills).toBe(
      150,
    );
    expect(data.skills.normalizationAudit.unrepairedUnbalancedTokenCount).toBe(
      0,
    );

    expect(data.rubric.isJobMatchScore).toBe(false);
    expect(data.rubric.fieldPresence).toHaveLength(8);
    expect(data.rubric.syntheticVsRealGap.syntheticCompleteRubricPct).toBe(100);
    expect(data.rubric.syntheticVsRealGap.realKaggleCompleteRubricPct).toBe(0);
    expect(data.rubric.syntheticVsRealGap.realKaggleWeightedReadinessPct).toBe(
      71.6,
    );
  });

  it("strips raw .md filenames from L1–L2 policies/matrix and preserves non-compliance medical leave caveat", () => {
    const govData = selectHrEmailAndGovernance(readyHr);
    expect(govData.status).toBe("ready");
    if (govData.status !== "ready") return;

    expect(govData.emailQueue.intentMix).toHaveLength(5);
    expect(govData.emailQueue.medicalLeaveCheck.isLiveComplianceMetric).toBe(
      false,
    );
    expect(govData.emailQueue.medicalLeaveCheck.matchedMedicalLeaveEmails).toBe(
      8,
    );
    expect(govData.emailQueue.medicalLeaveCheck.attachmentPresencePct).toBe(
      100,
    );

    expect(govData.governance.excludedAboveCeilingPolicyCount).toBe(2);
    expect(govData.governance.publicPolicies).toHaveLength(2);
    for (const doc of govData.governance.publicPolicies) {
      expect("fileName" in doc).toBe(false);
      expect(doc.classificationLevel).toBeLessThanOrEqual(2);
    }

    expect(govData.governance.policyCoverageMatrix).toHaveLength(2);
    for (const row of govData.governance.policyCoverageMatrix) {
      expect("policyRef" in row).toBe(false);
      expect(row.classificationLevel).toBeLessThanOrEqual(2);
    }
    expect(JSON.stringify(govData.governance)).not.toContain(".md");
  });

  it("exposes separate 15-item Degrees, 15-item Certifications, and 5-family Layout Density tables", () => {
    const qual = selectHrQualificationsAndDensity(readyHr);
    expect(qual.status).toBe("ready");
    if (qual.status !== "ready") return;

    expect(qual.degrees).toHaveLength(15);
    expect(qual.certifications).toHaveLength(15);
    expect(qual.layoutDensity).toHaveLength(5);
    for (const row of qual.layoutDensity) {
      expect(row.layoutLabel).not.toContain("_");
    }
  });

  it("builds filter-aware evidence map with reported_signal for HR-A05/HR-A06 and unavailable for all Phase 2 blocked insights", () => {
    const filteredEvidence = selectHrEvidenceCatalog(readyHr, {
      cohortOrigin: "Real Kaggle Cohort (Location Unavailable)",
      skillCountBucket: "all",
    });
    expect(filteredEvidence.status).toBe("ready");
    if (filteredEvidence.status !== "ready") return;

    expect(filteredEvidence.activeScope.kind).toBe("filtered_slice");
    expect(filteredEvidence.byId["HR-S01"]?.scope.kind).toBe("filtered_slice");
    expect(filteredEvidence.byId["HR-A01"]?.scope.kind).toBe("filtered_slice");
    expect(filteredEvidence.byId["HR-A01"]?.summaryValue).toContain(
      "71.6% weighted",
    );

    // HR-A05 & HR-A06 are Partial dev-email signals -> reported_signal on HR_EMAIL_DEV_SCOPE
    expect(filteredEvidence.byId["HR-A05"]?.readiness).toBe("Partial");
    expect(filteredEvidence.byId["HR-A05"]?.valueType).toBe("reported_signal");
    expect(filteredEvidence.byId["HR-A05"]?.scope).toEqual(HR_EMAIL_DEV_SCOPE);
    expect(filteredEvidence.byId["HR-A06"]?.readiness).toBe("Partial");
    expect(filteredEvidence.byId["HR-A06"]?.valueType).toBe("reported_signal");
    expect(filteredEvidence.byId["HR-A06"]?.scope).toEqual(HR_EMAIL_DEV_SCOPE);

    expect(filteredEvidence.byId["HR-S08"]?.scope).toEqual(
      HR_CROSS_DOMAIN_SCOPE,
    );
    expect(filteredEvidence.byId["HR-V01"]?.scope).toEqual(
      HR_CROSS_DOMAIN_SCOPE,
    );

    // All 5 Phase 2 blocked HR insights must resolve to unavailable
    for (const blockedId of [
      "HR-V02",
      "HR-V03",
      "HR-V04",
      "HR-V05",
      "HR-V06",
    ]) {
      expect(filteredEvidence.byId[blockedId]?.valueType).toBe("unavailable");
    }

    // Empty slice marks sliceable metrics unavailable cleanly
    const emptyEvidence = selectHrEvidenceCatalog(readyHr, {
      cohortOrigin: "Egypt Synthetic Cohort",
      skillCountBucket: "1-10",
    });
    expect(emptyEvidence.status).toBe("ready");
    if (emptyEvidence.status !== "ready") return;
    expect(emptyEvidence.byId["HR-S01"]?.valueType).toBe("unavailable");
    expect(emptyEvidence.byId["HR-A01"]?.valueType).toBe("unavailable");
  });
});