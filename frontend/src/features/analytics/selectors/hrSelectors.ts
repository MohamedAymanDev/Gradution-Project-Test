import {
  buildEvidenceMapFromCatalog,
  type EvidenceScope,
  type MetricEvidence,
  type MetricEvidenceOverride,
} from "../lib/evidenceContract";
import { type AnalyticsResult } from "../schemas/common.schema";
import { type HrAnalyticsSnapshot } from "../schemas/hr.schema";
import { roundHalfUp2 } from "./executiveSelectors";

export type HrCohortFilter = "all" | string;
export type HrSkillBucketFilter = "all" | string;

export interface HrSliceFilter {
  readonly cohortOrigin: HrCohortFilter;
  readonly skillCountBucket: HrSkillBucketFilter;
}

export const DEFAULT_HR_FILTER: HrSliceFilter = {
  cohortOrigin: "all",
  skillCountBucket: "all",
};

export const HR_RESUME_CORPUS_SCOPE: EvidenceScope = {
  kind: "full_snapshot",
  label: "Resume Ground Truth Corpus",
};

export const HR_EMAIL_DEV_SCOPE: EvidenceScope = {
  kind: "full_snapshot",
  label: "HR Email Dev Queue",
};

export const HR_CROSS_DOMAIN_SCOPE: EvidenceScope = {
  kind: "full_snapshot",
  label: "HR Corpus, Dev Emails & L1–L2 Policies",
};

const LAYOUT_FAMILY_LABELS: Readonly<Record<string, string>> = {
  template_1_to_6: "Template 1–6",
  undergrad_2page: "Undergrad 2-Page",
  dense_tech_2page: "Dense Tech 2-Page",
  enhancv_2col: "Enhancv 2-Column",
  real_kaggle: "Real Kaggle",
};

export function formatHrLayoutFamilyLabel(layoutFamily: string): string {
  const mapped = LAYOUT_FAMILY_LABELS[layoutFamily];
  if (mapped) return mapped;
  return layoutFamily
    .split("_")
    .filter((part) => part.length > 0)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

function parseSkillBucketSortKey(bucket: string): number {
  const match = /^(\d+)/.exec(bucket.trim());
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function formatHrSliceScope(filter: HrSliceFilter): EvidenceScope {
  const isFiltered =
    filter.cohortOrigin !== "all" || filter.skillCountBucket !== "all";
  if (!isFiltered) return HR_RESUME_CORPUS_SCOPE;

  const parts: string[] = [];
  const activeFilters: Record<string, string | number> = {};

  if (filter.cohortOrigin !== "all") {
    parts.push(filter.cohortOrigin);
    activeFilters.cohortOrigin = filter.cohortOrigin;
  }
  if (filter.skillCountBucket !== "all") {
    parts.push(`${filter.skillCountBucket} skills`);
    activeFilters.skillCountBucket = filter.skillCountBucket;
  }

  return {
    kind: "filtered_slice",
    label: `Filtered (${parts.join(" · ")})`,
    filters: activeFilters,
  };
}

function didTop20OrderOrValuesChange(
  afterList: HrAnalyticsSnapshot["resumeCorpus"]["skillsAnalytics"]["top20AfterParenRepairAndDedup"],
  beforeList: HrAnalyticsSnapshot["resumeCorpus"]["skillsAnalytics"]["top20BeforeParenRepairDedupOnly"],
): boolean {
  if (afterList.length !== beforeList.length) return true;
  for (let i = 0; i < afterList.length; i += 1) {
    const a = afterList[i];
    const b = beforeList[i];
    if (!a || !b || a.skill !== b.skill || a.cvCount !== b.cvCount) {
      return true;
    }
  }
  return false;
}

export interface HrFilterOptions {
  readonly status: "ready";
  readonly cohorts: readonly string[];
  readonly skillCountBuckets: readonly string[];
}

export interface SlicedHrLayoutRow {
  readonly layoutFamily: string;
  readonly layoutLabel: string;
  readonly cohortOrigin: string;
  readonly cvCount: number;
  readonly completeRubricCount: number;
  readonly incompleteRubricCount: number;
  readonly completeRubricPct: number;
  readonly shareOfSlicePct: number;
  /** Exact only when unfiltered or cohort-only filtered covering the full family; null otherwise. */
  readonly weightedFieldReadinessPct: number | null;
}

export interface SlicedHrSkillBucketRow {
  readonly bucket: string;
  readonly cvCount: number;
  readonly completeRubricCount: number;
  readonly incompleteRubricCount: number;
  readonly shareOfSlicePct: number;
}

export interface HrCubeSliceResult {
  readonly status: "ready";
  readonly filter: HrSliceFilter;
  readonly isFiltered: boolean;
  readonly isEmptySlice: boolean;
  readonly isLiveEmployeeOrAtsData: false;
  readonly hasTimestamps: false;
  readonly scope: EvidenceScope;
  readonly totalCvs: number;
  readonly corpusTotalCvs: number;
  /** Defined even on empty slices (`0 / corpusTotalCvs = 0%`); only slice-denominator rates become null. */
  readonly shareOfCorpusPct: number;
  readonly completeRubricCount: number;
  readonly incompleteRubricCount: number;
  readonly completeRubricPct: number | null;
  /** Exact CV-count-weighted readiness when skillCountBucket === "all" and all included families are complete; null otherwise. */
  readonly weightedFieldReadinessPct: number | null;
  readonly byLayoutFamily: readonly SlicedHrLayoutRow[];
  readonly skillBuckets: readonly SlicedHrSkillBucketRow[];
}

export interface HrKpisResult {
  readonly status: "ready";
  readonly isFiltered: boolean;
  readonly scope: EvidenceScope;
  readonly resumeCorpus: {
    readonly totalCvs: number;
    readonly corpusTotalCvs: number;
    readonly activeLayoutFamiliesCount: number;
    readonly totalLayoutFamiliesCount: number;
    readonly syntheticCvCount: number;
    readonly realKaggleCvCount: number;
    readonly piiGuardStatus: string;
    readonly isFiltered: boolean;
    readonly isEmptySlice: boolean;
    readonly isLiveEmployeeOrAtsData: false;
  };
  readonly rubricReadiness: {
    readonly completeRubricCount: number;
    readonly incompleteRubricCount: number;
    readonly completeRubricPct: number | null;
    readonly weightedFieldReadinessPct: number | null;
    readonly fullCorpusWeightedFieldReadinessPct: number;
    readonly isPartialOnlySlice: boolean;
    readonly isFiltered: boolean;
    readonly isEmptySlice: boolean;
    readonly isJobMatchScore: false;
    readonly weights: HrAnalyticsSnapshot["resumeCorpus"]["rubricReadinessHr02"]["weights"];
    readonly note: string;
  };
  readonly topNormalizedSkill: {
    readonly isAffectedByFilter: false;
    readonly nonFilteredScopeLabel: "Not filtered · Resume Corpus";
    readonly skill: string | null;
    readonly cvCount: number;
    readonly cvSharePct: number;
    readonly distinctRawSkillStrings: number;
    readonly distinctCleanedSkillStrings: number;
    readonly cvsWithBrokenParenthesisTokens: number;
    readonly cvsWithWithinCvDuplicateSkills: number;
    readonly unrepairedUnbalancedTokenCount: number;
    readonly didTop20RankingChangeAfterRepair: boolean;
  };
  readonly hrEmailDevQueue: {
    readonly isAffectedByFilter: false;
    readonly nonFilteredScopeLabel: "Not filtered · Dev Emails";
    readonly totalHrEmails: number;
    readonly highPriorityCount: number;
    readonly mediumPriorityCount: number;
    readonly lowPriorityCount: number;
    readonly attachmentCount: number;
    readonly attachmentRatePct: number;
    readonly internalCount: number;
    readonly externalCount: number;
    readonly isLiveHrOperations: false;
    readonly hasTimestamps: false;
  };
}

export interface HrRubricFieldPresenceRow {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly totalCvs: number;
  readonly pct: number;
}

export interface HrSkillsAndRubricResult {
  readonly status: "ready";
  readonly scope: EvidenceScope;
  readonly isAffectedByFilter: false;
  readonly nonFilteredScopeLabel: "Not filtered · Resume Corpus";
  readonly skills: {
    readonly top20: HrAnalyticsSnapshot["resumeCorpus"]["skillsAnalytics"]["top20AfterParenRepairAndDedup"];
    readonly pipelineStages: readonly string[];
    readonly compoundTokenNote: string;
    readonly didTop20RankingChangeAfterRepair: boolean;
    readonly normalizationAudit: {
      readonly rawSkillTotalOccurrences: number;
      readonly distinctRawSkillStrings: number;
      readonly distinctCleanedSkillStrings: number;
      readonly cvsWithWithinCvDuplicateSkills: number;
      readonly cvsWithBrokenParenthesisTokens: number;
      readonly repairedPatternCount: number;
      readonly unrepairedUnbalancedTokenCount: number;
    };
  };
  readonly rubric: {
    readonly weights: HrAnalyticsSnapshot["resumeCorpus"]["rubricReadinessHr02"]["weights"];
    readonly completeRubricRecords: {
      readonly count: number;
      readonly pct: number;
      readonly definition: string;
    };
    readonly weightedFieldReadiness: {
      readonly meanPct: number;
      readonly definition: string;
    };
    readonly companyCompleteness: {
      readonly count: number;
      readonly pct: number;
      readonly definition: string;
    };
    readonly syntheticVsRealGap: HrAnalyticsSnapshot["resumeCorpus"]["syntheticVsRealGap"];
    readonly fieldPresence: readonly HrRubricFieldPresenceRow[];
    readonly isJobMatchScore: false;
    readonly note: string;
  };
}

type PublicHrPolicyItem =
  HrAnalyticsSnapshot["governanceAndPolicyCoverage"]["publicHrPoliciesL1ToL2"][number];
type PolicyMatrixEntry =
  HrAnalyticsSnapshot["governanceAndPolicyCoverage"]["policyToDataCoverageMatrix"]["entries"][number];

export interface PublicHrPolicySummary {
  readonly title: string;
  readonly classificationLevel: PublicHrPolicyItem["classificationLevel"];
  readonly documentType: PublicHrPolicyItem["documentType"];
  readonly effectiveDate: string;
}

export interface CleanPolicyCoverageRow {
  readonly title: string;
  readonly classificationLevel: PolicyMatrixEntry["classificationLevel"];
  readonly documentType: PolicyMatrixEntry["documentType"];
  readonly observableDataCoveragePhase1: string;
  readonly phase2Requirement: string;
}

export interface HrEmailAndGovernanceResult {
  readonly status: "ready";
  readonly emailQueue: {
    readonly scope: EvidenceScope;
    readonly isAffectedByFilter: false;
    readonly nonFilteredScopeLabel: "Not filtered · Dev Emails";
    readonly isLiveHrOperations: false;
    readonly hasTimestamps: false;
    readonly totalHrEmails: number;
    readonly priorityBreakdown: HrAnalyticsSnapshot["hrEmailDevQueue"]["priorityBreakdown"];
    readonly senderOriginBreakdown: HrAnalyticsSnapshot["hrEmailDevQueue"]["senderOriginBreakdown"];
    readonly withAttachmentCount: number;
    readonly attachmentRatePct: number;
    readonly intentMix: HrAnalyticsSnapshot["hrEmailDevQueue"]["intentMix"];
    readonly medicalLeaveCheck: {
      readonly label: string;
      readonly isLiveComplianceMetric: false;
      readonly matchedMedicalLeaveEmails: number;
      readonly withAttachmentCount: number;
      readonly attachmentPresencePct: number | null;
      readonly disclaimer: string;
    };
  };
  readonly governance: {
    readonly scope: EvidenceScope;
    readonly isAffectedByFilter: false;
    readonly nonFilteredScopeLabel: "Not filtered · L1–L2 Policies";
    readonly kbInspectionStatus: string;
    readonly staticPublicClassificationCeiling: number;
    readonly excludedAboveCeilingPolicyCount: number;
    readonly classificationSecurityNote: string;
    readonly publicPolicies: readonly PublicHrPolicySummary[];
    readonly policyCoverageMatrix: readonly CleanPolicyCoverageRow[];
    readonly matrixNote: string;
  };
}

export interface HrDegreeRow {
  readonly degree: string;
  readonly count: number;
  readonly shareOfCorpusPct: number;
}

export interface HrCertificationRow {
  readonly certification: string;
  readonly count: number;
  readonly shareOfCorpusPct: number;
}

export interface HrLayoutDensityRow {
  readonly layoutFamily: string;
  readonly layoutLabel: string;
  readonly cohortOrigin: string;
  readonly cvCount: number;
  readonly sharePct: number;
  readonly cleanedUniqueSkillMin: number;
  readonly cleanedUniqueSkillMedian: number;
  readonly cleanedUniqueSkillMax: number;
  readonly experienceMedian: number;
  readonly certificationsMedian: number;
  readonly missingSummaryCount: number;
  readonly completeRubricPct: number;
  readonly weightedFieldReadinessPct: number;
}

export interface HrQualificationsAndDensityResult {
  readonly status: "ready";
  readonly scope: EvidenceScope;
  readonly isAffectedByFilter: false;
  readonly nonFilteredScopeLabel: "Not filtered · Resume Corpus";
  readonly corpusTotalCvs: number;
  readonly degrees: readonly HrDegreeRow[];
  readonly certifications: readonly HrCertificationRow[];
  readonly layoutDensity: readonly HrLayoutDensityRow[];
}

export function selectHrFilterOptions(
  hr: AnalyticsResult<HrAnalyticsSnapshot>,
): HrFilterOptions | { readonly status: "error"; readonly message: string } {
  if (hr.status === "error") return hr;

  const cohorts = Array.from(
    new Set(
      hr.data.resumeCorpus.cohortAttribution.map((entry) => entry.cohortOrigin),
    ),
  );

  const bucketSet = new Set<string>();
  for (const row of hr.data.cube) {
    bucketSet.add(row.skillCountBucket);
  }
  const skillCountBuckets = Array.from(bucketSet).sort(
    (a, b) =>
      parseSkillBucketSortKey(a) - parseSkillBucketSortKey(b) ||
      a.localeCompare(b),
  );

  return {
    status: "ready",
    cohorts,
    skillCountBuckets,
  };
}

/**
 * Slices Resume Ground Truth Corpus metrics via `snapshot.cube` by cohortOrigin and skillCountBucket.
 * Never merges HR Email Dev Queue (40 emails) into Resume Corpus (2,050 CVs).
 * Computes exact CV-count-weighted readiness only when `skillCountBucket === "all"` AND every
 * included layout family is represented in full (`acc.cvCount === meta.cvCount`).
 */
export function selectHrCubeSlice(
  hr: AnalyticsResult<HrAnalyticsSnapshot>,
  filter: HrSliceFilter = DEFAULT_HR_FILTER,
): HrCubeSliceResult | { readonly status: "error"; readonly message: string } {
  if (hr.status === "error") return hr;

  const snapshot = hr.data;
  const isFiltered =
    filter.cohortOrigin !== "all" || filter.skillCountBucket !== "all";
  const scope = formatHrSliceScope(filter);
  const canComputeWeightedReadiness = filter.skillCountBucket === "all";

  const familyMetaMap = new Map(
    snapshot.resumeCorpus.layoutFamilies.map((fam) => [fam.layoutFamily, fam]),
  );

  const matchingRows = snapshot.cube.filter((row) => {
    if (
      filter.cohortOrigin !== "all" &&
      row.cohortOrigin !== filter.cohortOrigin
    ) {
      return false;
    }
    if (
      filter.skillCountBucket !== "all" &&
      row.skillCountBucket !== filter.skillCountBucket
    ) {
      return false;
    }
    return true;
  });

  let totalCvs = 0;
  let completeRubricCount = 0;
  let incompleteRubricCount = 0;

  const layoutAcc = new Map<
    string,
    {
      cohortOrigin: string;
      cvCount: number;
      completeRubricCount: number;
      incompleteRubricCount: number;
    }
  >();
  const bucketAcc = new Map<
    string,
    {
      cvCount: number;
      completeRubricCount: number;
      incompleteRubricCount: number;
    }
  >();

  for (const row of matchingRows) {
    totalCvs += row.cvCount;
    if (row.isCompleteRubric) completeRubricCount += row.cvCount;
    else incompleteRubricCount += row.cvCount;

    const existingLayout = layoutAcc.get(row.layoutFamily);
    if (existingLayout) {
      existingLayout.cvCount += row.cvCount;
      if (row.isCompleteRubric) {
        existingLayout.completeRubricCount += row.cvCount;
      } else {
        existingLayout.incompleteRubricCount += row.cvCount;
      }
    } else {
      layoutAcc.set(row.layoutFamily, {
        cohortOrigin: row.cohortOrigin,
        cvCount: row.cvCount,
        completeRubricCount: row.isCompleteRubric ? row.cvCount : 0,
        incompleteRubricCount: row.isCompleteRubric ? 0 : row.cvCount,
      });
    }

    const existingBucket = bucketAcc.get(row.skillCountBucket);
    if (existingBucket) {
      existingBucket.cvCount += row.cvCount;
      if (row.isCompleteRubric) {
        existingBucket.completeRubricCount += row.cvCount;
      } else {
        existingBucket.incompleteRubricCount += row.cvCount;
      }
    } else {
      bucketAcc.set(row.skillCountBucket, {
        cvCount: row.cvCount,
        completeRubricCount: row.isCompleteRubric ? row.cvCount : 0,
        incompleteRubricCount: row.isCompleteRubric ? 0 : row.cvCount,
      });
    }
  }

  const isEmptySlice = totalCvs === 0;
  const corpusTotalCvs = snapshot.overview.totalResumeGroundTruthCvs;
  const shareOfCorpusPct =
    corpusTotalCvs > 0 ? roundHalfUp2((totalCvs / corpusTotalCvs) * 100) : 0;
  const completeRubricPct = !isEmptySlice
    ? roundHalfUp2((completeRubricCount / totalCvs) * 100)
    : null;

  const canonicalLayoutOrder = snapshot.resumeCorpus.layoutFamilies.map(
    (fam) => fam.layoutFamily,
  );
  const orderedLayouts: string[] = [...canonicalLayoutOrder];
  for (const fam of layoutAcc.keys()) {
    if (!orderedLayouts.includes(fam)) orderedLayouts.push(fam);
  }

  let weightedReadinessNumerator = 0;
  let weightedReadinessDenominator = 0;

  const byLayoutFamily: SlicedHrLayoutRow[] = [];
  for (const layoutFamily of orderedLayouts) {
    const acc = layoutAcc.get(layoutFamily);
    if (!acc || acc.cvCount <= 0) continue;

    const meta = familyMetaMap.get(layoutFamily);
    const familyWeighted =
      canComputeWeightedReadiness && meta && acc.cvCount === meta.cvCount
        ? meta.weightedFieldReadinessPct
        : null;

    if (familyWeighted !== null) {
      weightedReadinessNumerator += acc.cvCount * familyWeighted;
      weightedReadinessDenominator += acc.cvCount;
    }

    byLayoutFamily.push({
      layoutFamily,
      layoutLabel: formatHrLayoutFamilyLabel(layoutFamily),
      cohortOrigin: acc.cohortOrigin,
      cvCount: acc.cvCount,
      completeRubricCount: acc.completeRubricCount,
      incompleteRubricCount: acc.incompleteRubricCount,
      completeRubricPct: roundHalfUp2(
        (acc.completeRubricCount / acc.cvCount) * 100,
      ),
      shareOfSlicePct: roundHalfUp2((acc.cvCount / totalCvs) * 100),
      weightedFieldReadinessPct: familyWeighted,
    });
  }

  const weightedFieldReadinessPct =
    !isEmptySlice &&
    canComputeWeightedReadiness &&
    weightedReadinessDenominator === totalCvs
      ? roundHalfUp2(weightedReadinessNumerator / weightedReadinessDenominator)
      : null;

  const skillBuckets: SlicedHrSkillBucketRow[] = Array.from(bucketAcc.entries())
    .sort(
      (a, b) =>
        parseSkillBucketSortKey(a[0]) - parseSkillBucketSortKey(b[0]) ||
        a[0].localeCompare(b[0]),
    )
    .map(([bucket, acc]) => ({
      bucket,
      cvCount: acc.cvCount,
      completeRubricCount: acc.completeRubricCount,
      incompleteRubricCount: acc.incompleteRubricCount,
      shareOfSlicePct: roundHalfUp2((acc.cvCount / totalCvs) * 100),
    }));

  return {
    status: "ready",
    filter,
    isFiltered,
    isEmptySlice,
    isLiveEmployeeOrAtsData: false,
    hasTimestamps: false,
    scope,
    totalCvs,
    corpusTotalCvs,
    shareOfCorpusPct,
    completeRubricCount,
    incompleteRubricCount,
    completeRubricPct,
    weightedFieldReadinessPct,
    byLayoutFamily,
    skillBuckets,
  };
}

/** Band 1 KPI selector separating sliceable Resume Corpus metrics from full-corpus skills and HR Email Dev Queue. */
export function selectHrKpis(
  hr: AnalyticsResult<HrAnalyticsSnapshot>,
  filter: HrSliceFilter = DEFAULT_HR_FILTER,
): HrKpisResult | { readonly status: "error"; readonly message: string } {
  if (hr.status === "error") return hr;

  const slice = selectHrCubeSlice(hr, filter);
  if (slice.status === "error") return slice;

  const ov = hr.data.overview;
  const gap = hr.data.resumeCorpus.syntheticVsRealGap;
  const rubric = hr.data.resumeCorpus.rubricReadinessHr02;
  const skills = hr.data.resumeCorpus.skillsAnalytics;
  const skillAudit = hr.data.dataQuality.resumeCorpus.skillNormalizationAudit;
  const emailQueue = hr.data.hrEmailDevQueue;

  return {
    status: "ready",
    isFiltered: slice.isFiltered,
    scope: slice.scope,
    resumeCorpus: {
      totalCvs: slice.totalCvs,
      corpusTotalCvs: slice.corpusTotalCvs,
      activeLayoutFamiliesCount: slice.byLayoutFamily.length,
      totalLayoutFamiliesCount: ov.layoutFamilyCount,
      syntheticCvCount: gap.syntheticCvCount,
      realKaggleCvCount: gap.realKaggleCvCount,
      piiGuardStatus: ov.piiGuardStatus,
      isFiltered: slice.isFiltered,
      isEmptySlice: slice.isEmptySlice,
      isLiveEmployeeOrAtsData: false,
    },
    rubricReadiness: {
      completeRubricCount: slice.completeRubricCount,
      incompleteRubricCount: slice.incompleteRubricCount,
      completeRubricPct: slice.completeRubricPct,
      weightedFieldReadinessPct: slice.weightedFieldReadinessPct,
      fullCorpusWeightedFieldReadinessPct: ov.weightedFieldReadinessPct,
      isPartialOnlySlice: !slice.isEmptySlice && slice.completeRubricCount === 0,
      isFiltered: slice.isFiltered,
      isEmptySlice: slice.isEmptySlice,
      isJobMatchScore: false,
      weights: rubric.weights,
      note: rubric.note,
    },
    topNormalizedSkill: {
      isAffectedByFilter: false,
      nonFilteredScopeLabel: "Not filtered · Resume Corpus",
      skill: ov.topCleanedDeduplicatedSkill.skill,
      cvCount: ov.topCleanedDeduplicatedSkill.cvCount,
      cvSharePct: ov.topCleanedDeduplicatedSkill.cvSharePct,
      distinctRawSkillStrings: skillAudit.distinctRawSkillStrings,
      distinctCleanedSkillStrings: skillAudit.distinctCleanedSkillStrings,
      cvsWithBrokenParenthesisTokens: skillAudit.cvsWithBrokenParenthesisTokens,
      cvsWithWithinCvDuplicateSkills: skillAudit.cvsWithWithinCvDuplicateSkills,
      unrepairedUnbalancedTokenCount: skillAudit.unrepairedUnbalancedTokenCount,
      didTop20RankingChangeAfterRepair: didTop20OrderOrValuesChange(
        skills.top20AfterParenRepairAndDedup,
        skills.top20BeforeParenRepairDedupOnly,
      ),
    },
    hrEmailDevQueue: {
      isAffectedByFilter: false,
      nonFilteredScopeLabel: "Not filtered · Dev Emails",
      totalHrEmails: emailQueue.totalHrEmails,
      highPriorityCount: emailQueue.priorityBreakdown.high,
      mediumPriorityCount: emailQueue.priorityBreakdown.medium,
      lowPriorityCount: emailQueue.priorityBreakdown.low,
      attachmentCount: emailQueue.withAttachmentCount,
      attachmentRatePct: emailQueue.attachmentRatePct,
      internalCount: emailQueue.senderOriginBreakdown.internal,
      externalCount: emailQueue.senderOriginBreakdown.external,
      isLiveHrOperations: false,
      hasTimestamps: false,
    },
  };
}

/** Band 2 right card: full-corpus normalized Top 20 skills (HR-S02) and hr_02 rubric field presence (HR-A01, HR-A02). */
export function selectHrSkillsAndRubric(
  hr: AnalyticsResult<HrAnalyticsSnapshot>,
):
  | HrSkillsAndRubricResult
  | { readonly status: "error"; readonly message: string } {
  if (hr.status === "error") return hr;

  const totalCvs = hr.data.overview.totalResumeGroundTruthCvs;
  const skills = hr.data.resumeCorpus.skillsAnalytics;
  const audit = hr.data.dataQuality.resumeCorpus.skillNormalizationAudit;
  const rubric = hr.data.resumeCorpus.rubricReadinessHr02;
  const fp = rubric.fieldPresenceCounts;

  const fieldDefinitions: readonly {
    readonly key: string;
    readonly label: string;
    readonly count: number | undefined;
  }[] = [
    { key: "skillsPresent", label: "Skills Present", count: fp.skillsPresent },
    {
      key: "experiencePresent",
      label: "Experience Section",
      count: fp.experiencePresent,
    },
    {
      key: "educationPresent",
      label: "Education Section",
      count: fp.educationPresent,
    },
    {
      key: "experienceAllDurationsPresent",
      label: "All Experience Durations",
      count: fp.experienceAllDurationsPresent,
    },
    {
      key: "experienceAllCompaniesPresent",
      label: "All Experience Companies",
      count: fp.experienceAllCompaniesPresent,
    },
    {
      key: "experienceNonEmptyDescriptionsPresent",
      label: "Non-Empty Impact Descriptions",
      count: fp.experienceNonEmptyDescriptionsPresent,
    },
    {
      key: "educationAllInstitutionsPresent",
      label: "All Education Institutions",
      count: fp.educationAllInstitutionsPresent,
    },
    {
      key: "certificationsPresent",
      label: "Certifications Present",
      count: fp.certificationsPresent,
    },
  ];

  const fieldPresence: HrRubricFieldPresenceRow[] = [];
  for (const entry of fieldDefinitions) {
    if (typeof entry.count !== "number") continue;
    fieldPresence.push({
      key: entry.key,
      label: entry.label,
      count: entry.count,
      totalCvs,
      pct: totalCvs > 0 ? roundHalfUp2((entry.count / totalCvs) * 100) : 0,
    });
  }

  return {
    status: "ready",
    scope: HR_RESUME_CORPUS_SCOPE,
    isAffectedByFilter: false,
    nonFilteredScopeLabel: "Not filtered · Resume Corpus",
    skills: {
      top20: [...skills.top20AfterParenRepairAndDedup],
      pipelineStages: [...skills.pipelineStages],
      compoundTokenNote: skills.compoundTokenNote,
      didTop20RankingChangeAfterRepair: didTop20OrderOrValuesChange(
        skills.top20AfterParenRepairAndDedup,
        skills.top20BeforeParenRepairDedupOnly,
      ),
      normalizationAudit: {
        rawSkillTotalOccurrences: audit.rawSkillTotalOccurrences,
        distinctRawSkillStrings: audit.distinctRawSkillStrings,
        distinctCleanedSkillStrings: audit.distinctCleanedSkillStrings,
        cvsWithWithinCvDuplicateSkills: audit.cvsWithWithinCvDuplicateSkills,
        cvsWithBrokenParenthesisTokens: audit.cvsWithBrokenParenthesisTokens,
        repairedPatternCount: audit.repairedParenthesisPatterns.length,
        unrepairedUnbalancedTokenCount: audit.unrepairedUnbalancedTokenCount,
      },
    },
    rubric: {
      weights: rubric.weights,
      completeRubricRecords: {
        count: rubric.completeRubricRecords.count,
        pct: rubric.completeRubricRecords.pct,
        definition: rubric.completeRubricRecords.definition,
      },
      weightedFieldReadiness: {
        meanPct: rubric.weightedFieldReadiness.meanPct,
        definition: rubric.weightedFieldReadiness.definition,
      },
      companyCompleteness: {
        count: rubric.companyCompleteness.count,
        pct: rubric.companyCompleteness.pct,
        definition: rubric.companyCompleteness.definition,
      },
      syntheticVsRealGap: hr.data.resumeCorpus.syntheticVsRealGap,
      fieldPresence,
      isJobMatchScore: false,
      note: rubric.note,
    },
  };
}

/** Band 3 left card: HR Email Dev Queue intents (HR-S06/S07/A05) and Fail-Closed L1–L2 policy matrix (HR-V01). */
export function selectHrEmailAndGovernance(
  hr: AnalyticsResult<HrAnalyticsSnapshot>,
):
  | HrEmailAndGovernanceResult
  | { readonly status: "error"; readonly message: string } {
  if (hr.status === "error") return hr;

  const eq = hr.data.hrEmailDevQueue;
  const med = eq.devSetPolicyChecks.hr01MedicalLeaveAttachmentCheck;
  const gov = hr.data.governanceAndPolicyCoverage;

  // Deliberately omit raw markdown filenames (`fileName` / `policyRef`) from executive UI metadata
  const publicPolicies: PublicHrPolicySummary[] = gov.publicHrPoliciesL1ToL2.map(
    (doc) => ({
      title: doc.title,
      classificationLevel: doc.classificationLevel,
      documentType: doc.documentType,
      effectiveDate: doc.effectiveDate,
    }),
  );

  const policyCoverageMatrix: CleanPolicyCoverageRow[] =
    gov.policyToDataCoverageMatrix.entries.map((entry) => ({
      title: entry.title,
      classificationLevel: entry.classificationLevel,
      documentType: entry.documentType,
      observableDataCoveragePhase1: entry.observableDataCoveragePhase1,
      phase2Requirement: entry.phase2Requirement,
    }));

  return {
    status: "ready",
    emailQueue: {
      scope: HR_EMAIL_DEV_SCOPE,
      isAffectedByFilter: false,
      nonFilteredScopeLabel: "Not filtered · Dev Emails",
      isLiveHrOperations: false,
      hasTimestamps: false,
      totalHrEmails: eq.totalHrEmails,
      priorityBreakdown: eq.priorityBreakdown,
      senderOriginBreakdown: eq.senderOriginBreakdown,
      withAttachmentCount: eq.withAttachmentCount,
      attachmentRatePct: eq.attachmentRatePct,
      intentMix: [...eq.intentMix],
      medicalLeaveCheck: {
        label: med.label,
        isLiveComplianceMetric: false,
        matchedMedicalLeaveEmails: med.matchedMedicalLeaveEmails,
        withAttachmentCount: med.withAttachmentCount,
        attachmentPresencePct: med.attachmentPresencePct,
        disclaimer: med.disclaimer,
      },
    },
    governance: {
      scope: HR_CROSS_DOMAIN_SCOPE,
      isAffectedByFilter: false,
      nonFilteredScopeLabel: "Not filtered · L1–L2 Policies",
      kbInspectionStatus: gov.kbInspectionStatus,
      staticPublicClassificationCeiling: gov.staticPublicClassificationCeiling,
      excludedAboveCeilingPolicyCount: gov.excludedAboveCeilingPolicyCount,
      classificationSecurityNote: gov.classificationSecurityNote,
      publicPolicies,
      policyCoverageMatrix,
      matrixNote: gov.policyToDataCoverageMatrix.note,
    },
  };
}

/** Band 3 right card: 3 compact tabs — Degrees, Certifications (HR-S05), and Layout Density (HR-S03). */
export function selectHrQualificationsAndDensity(
  hr: AnalyticsResult<HrAnalyticsSnapshot>,
):
  | HrQualificationsAndDensityResult
  | { readonly status: "error"; readonly message: string } {
  if (hr.status === "error") return hr;

  const corpusTotalCvs = hr.data.overview.totalResumeGroundTruthCvs;
  const edu = hr.data.resumeCorpus.educationAndCertifications;

  const degrees: HrDegreeRow[] = edu.top15Degrees.map((item) => ({
    degree: item.degree,
    count: item.count,
    shareOfCorpusPct:
      corpusTotalCvs > 0
        ? roundHalfUp2((item.count / corpusTotalCvs) * 100)
        : 0,
  }));

  const certifications: HrCertificationRow[] =
    edu.top15NormalizedCertifications.map((item) => ({
      certification: item.certification,
      count: item.count,
      shareOfCorpusPct:
        corpusTotalCvs > 0
          ? roundHalfUp2((item.count / corpusTotalCvs) * 100)
          : 0,
    }));

  const layoutDensity: HrLayoutDensityRow[] =
    hr.data.resumeCorpus.layoutFamilies.map((fam) => ({
      layoutFamily: fam.layoutFamily,
      layoutLabel: formatHrLayoutFamilyLabel(fam.layoutFamily),
      cohortOrigin: fam.cohortOrigin,
      cvCount: fam.cvCount,
      sharePct: fam.sharePct,
      cleanedUniqueSkillMin: fam.cleanedUniqueSkillCount.min,
      cleanedUniqueSkillMedian: fam.cleanedUniqueSkillCount.median,
      cleanedUniqueSkillMax: fam.cleanedUniqueSkillCount.max,
      experienceMedian: fam.experienceEntries.median,
      certificationsMedian: fam.certificationsCount.median,
      missingSummaryCount: fam.missingSummaryCount,
      completeRubricPct: fam.completeRubricPct,
      weightedFieldReadinessPct: fam.weightedFieldReadinessPct,
    }));

  return {
    status: "ready",
    scope: HR_RESUME_CORPUS_SCOPE,
    isAffectedByFilter: false,
    nonFilteredScopeLabel: "Not filtered · Resume Corpus",
    corpusTotalCvs,
    degrees,
    certifications,
    layoutDensity,
  };
}

/**
 * Filter-aware evidence map consumable by both HrDashboardView and Data Copilot.
 * Cube-sliceable metrics reflect active filter scope; HR Email Dev Queue signals
 * preserve `HR_EMAIL_DEV_SCOPE` and `reported_signal` where non-operational;
 * Phase 2 blocked insights default cleanly to `unavailable`.
 */
export function selectHrEvidenceCatalog(
  hr: AnalyticsResult<HrAnalyticsSnapshot>,
  filter: HrSliceFilter = DEFAULT_HR_FILTER,
):
  | {
      readonly status: "ready";
      readonly activeScope: EvidenceScope;
      readonly byId: Readonly<Record<string, MetricEvidence>>;
    }
  | { readonly status: "error"; readonly message: string } {
  if (hr.status === "error") return hr;

  const slice = selectHrCubeSlice(hr, filter);
  if (slice.status === "error") return slice;

  const ov = hr.data.overview;
  const dq = hr.data.dataQuality;
  const gap = hr.data.resumeCorpus.syntheticVsRealGap;
  const eq = hr.data.hrEmailDevQueue;
  const med = eq.devSetPolicyChecks.hr01MedicalLeaveAttachmentCheck;
  const rec = eq.devSetPolicyChecks.hr02RecruitmentWorkflowSignals;
  const gov = hr.data.governanceAndPolicyCoverage;

  const overrides: Record<string, MetricEvidenceOverride> = {
    "HR-S01": {
      summaryValue: !slice.isEmptySlice
        ? `${slice.totalCvs.toLocaleString("en-US")} CVs across ${slice.byLayoutFamily.length} layout families (not live HRIS/ATS)`
        : "Unavailable for empty slice",
      valueType: !slice.isEmptySlice ? "actual" : "unavailable",
      scope: slice.scope,
    },
    "HR-S02": {
      summaryValue: `${ov.topCleanedDeduplicatedSkill.skill ?? "Unavailable"} (${ov.topCleanedDeduplicatedSkill.cvCount} CVs · ${ov.topCleanedDeduplicatedSkill.cvSharePct}%); ${dq.resumeCorpus.skillNormalizationAudit.cvsWithBrokenParenthesisTokens} parenthesis repairs`,
      valueType: "actual",
      scope: HR_RESUME_CORPUS_SCOPE,
    },
    "HR-S03": {
      valueType: "actual",
      scope: HR_RESUME_CORPUS_SCOPE,
    },
    "HR-S04": {
      valueType: "actual",
      scope: HR_RESUME_CORPUS_SCOPE,
    },
    "HR-S05": {
      valueType: "actual",
      scope: HR_RESUME_CORPUS_SCOPE,
    },
    "HR-S06": {
      summaryValue: `${eq.totalHrEmails} HR dev emails across ${eq.intentMix.length} intents (undated dev set)`,
      valueType: "actual",
      scope: HR_EMAIL_DEV_SCOPE,
    },
    "HR-S07": {
      summaryValue: `${eq.priorityBreakdown.high} high / ${eq.priorityBreakdown.medium} medium / ${eq.priorityBreakdown.low} low · ${eq.attachmentRatePct}% with attachment`,
      valueType: "actual",
      scope: HR_EMAIL_DEV_SCOPE,
    },
    "HR-S08": {
      summaryValue: `${dq.resumeCorpus.rejectedItems} CV rejected · ${dq.hrEmailDevQueue.rejectedItems} email rejected · PII guard: ${ov.piiGuardStatus}`,
      valueType: "actual",
      scope: HR_CROSS_DOMAIN_SCOPE,
    },
    "HR-A01": {
      summaryValue:
        slice.completeRubricPct !== null
          ? slice.weightedFieldReadinessPct !== null
            ? `${slice.completeRubricPct}% complete (${slice.completeRubricCount.toLocaleString("en-US")}/${slice.totalCvs.toLocaleString("en-US")}) · ${slice.weightedFieldReadinessPct}% weighted field readiness (not JD match)`
            : `${slice.completeRubricPct}% complete (${slice.completeRubricCount.toLocaleString("en-US")}/${slice.totalCvs.toLocaleString("en-US")}) · field presence only (not JD match)`
          : "Unavailable for empty slice",
      valueType: slice.completeRubricPct !== null ? "actual" : "unavailable",
      scope: slice.scope,
    },
    "HR-A02": {
      summaryValue: `Synthetic (${gap.syntheticCvCount}): ${gap.syntheticCompleteRubricPct}% complete vs. Real Kaggle (${gap.realKaggleCvCount}): ${gap.realKaggleCompleteRubricPct}% complete (${gap.realKaggleWeightedReadinessPct}% weighted)`,
      valueType: "actual",
      scope: HR_RESUME_CORPUS_SCOPE,
    },
    "HR-A03": {
      valueType: "actual",
      scope: HR_RESUME_CORPUS_SCOPE,
    },
    "HR-A04": {
      valueType: "actual",
      scope: HR_RESUME_CORPUS_SCOPE,
    },
    "HR-A05": {
      summaryValue:
        med.attachmentPresencePct !== null
          ? `${med.withAttachmentCount}/${med.matchedMedicalLeaveEmails} medical-leave dev templates with attachment (${med.attachmentPresencePct}% — not live compliance)`
          : `${med.withAttachmentCount}/${med.matchedMedicalLeaveEmails} medical-leave dev templates with attachment (not live compliance)`,
      valueType: "reported_signal",
      scope: HR_EMAIL_DEV_SCOPE,
    },
    "HR-A06": {
      summaryValue: `${rec.applicationEmailsDetected} application emails & ${rec.offerApprovalEmailsDetected} offer approval emails (${rec.slaStatus})`,
      valueType: "reported_signal",
      scope: HR_EMAIL_DEV_SCOPE,
    },
    "HR-A07": {
      valueType: "actual",
      scope: HR_RESUME_CORPUS_SCOPE,
    },
    "HR-V01": {
      summaryValue: `${gov.publicHrPoliciesL1ToL2.length} L1–L2 HR docs inspected; ${gov.excludedAboveCeilingPolicyCount} restricted L3–L4 policies withheld fail-closed`,
      valueType: "actual",
      scope: HR_CROSS_DOMAIN_SCOPE,
    },
  };

  const byId = buildEvidenceMapFromCatalog(
    hr.data.insightCatalog,
    "hr",
    HR_RESUME_CORPUS_SCOPE,
    overrides,
  );

  return {
    status: "ready",
    activeScope: slice.scope,
    byId,
  };
}