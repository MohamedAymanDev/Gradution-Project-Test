import {
  buildEvidenceMapFromCatalog,
  type EvidenceScope,
  type MetricEvidence,
  type MetricEvidenceOverride,
} from "../lib/evidenceContract";
import { type AnalyticsResult } from "../schemas/common.schema";
import { type EmailAnalyticsSnapshot } from "../schemas/email.schema";
import { roundHalfUp2 } from "./executiveSelectors";

export type EmailCategoryFilter = "all" | string;
export type EmailPriorityFilter = "all" | "high" | "medium" | "low";

export interface EmailSliceFilter {
  readonly category: EmailCategoryFilter;
  readonly priority: EmailPriorityFilter;
}

export const DEFAULT_EMAIL_FILTER: EmailSliceFilter = {
  category: "all",
  priority: "all",
};

export const EMAIL_STAGE1_SCOPE: EvidenceScope = {
  kind: "full_snapshot",
  label: "Stage 1 Offline Corpus",
};

export const EMAIL_STAGE2_SCOPE: EvidenceScope = {
  kind: "full_snapshot",
  label: "Stage 2 Routing Dev Set",
};

export const EMAIL_CROSS_STAGE_SCOPE: EvidenceScope = {
  kind: "full_snapshot",
  label: "Stage 1 & Stage 2 Quality Audit",
};

export interface EmailFilterOptions {
  readonly status: "ready";
  readonly categories: readonly string[];
  readonly priorities: readonly ("high" | "medium" | "low")[];
}

export interface SlicedEmailCategoryRow {
  readonly category: string;
  readonly total: number;
  readonly high: number;
  readonly medium: number;
  readonly low: number;
  readonly highPriorityPct: number;
  readonly attachments: number;
  readonly attachmentPct: number;
  readonly shareOfSlicePct: number;
}

export interface SlicedSenderDomainRow {
  readonly domainClass: string;
  readonly count: number;
  readonly shareOfSlicePct: number | null;
}

export interface SlicedEmailSourceRow {
  readonly source: string;
  readonly count: number;
  readonly shareOfSlicePct: number | null;
}

export interface EmailStage2CubeSliceResult {
  readonly status: "ready";
  readonly filter: EmailSliceFilter;
  readonly isFiltered: boolean;
  readonly isEmptySlice: boolean;
  readonly isLiveInboxTraffic: false;
  readonly hasTimestamps: false;
  readonly scope: EvidenceScope;
  readonly totalEmails: number;
  readonly stage2TotalEmails: number;
  readonly shareOfStage2Pct: number;
  readonly highPriorityCount: number;
  readonly mediumPriorityCount: number;
  readonly lowPriorityCount: number;
  readonly highPriorityPct: number | null;
  readonly attachmentCount: number;
  readonly attachmentRatePct: number | null;
  readonly financePlusLegalAttachments: number;
  readonly financePlusLegalShareOfSliceAttachmentsPct: number | null;
  readonly isOcrWorkloadProof: false;
  readonly attachmentNote: string;
  readonly byCategory: readonly SlicedEmailCategoryRow[];
  readonly senderDomains: readonly SlicedSenderDomainRow[];
  readonly sourceBreakdown: readonly SlicedEmailSourceRow[];
}

export interface EmailKpisResult {
  readonly status: "ready";
  readonly isFiltered: boolean;
  readonly scope: EvidenceScope;
  readonly routedQueue: {
    readonly totalEmails: number;
    readonly stage2TotalEmails: number;
    readonly highPriorityCount: number;
    readonly highPriorityPct: number | null;
    readonly isFiltered: boolean;
    readonly isEmptySlice: boolean;
    readonly isLiveInboxTraffic: false;
  };
  readonly attachmentRate: {
    readonly attachmentCount: number;
    readonly attachmentRatePct: number | null;
    readonly financePlusLegalAttachments: number;
    readonly financePlusLegalShareOfSliceAttachmentsPct: number | null;
    readonly isFiltered: boolean;
    readonly isEmptySlice: boolean;
    readonly isOcrWorkloadProof: false;
    readonly note: string;
  };
  readonly becAttempts: {
    readonly isAffectedByFilter: false;
    readonly nonFilteredScopeLabel: "Not filtered · Stage 2";
    readonly totalBecAttempts: number;
    readonly validatedSingleAmountBecTotalUsd: number;
    readonly avgSingleAmountAttemptUsd: number;
    readonly minSingleAmountAttemptUsd: number;
    readonly maxSingleAmountAttemptUsd: number;
    readonly shareOfStage2Pct: number;
    readonly shareOfStage2SpamPct: number;
    readonly isConfirmedFinancialLoss: false;
    readonly isConfirmedSystemBlocked: false;
    readonly datasetLabelPriorityNote: string;
    readonly disclaimer: string;
  };
  readonly spamCorpusRate: {
    readonly isAffectedByFilter: false;
    readonly nonFilteredScopeLabel: "Not filtered · Stage 1";
    readonly stage1TotalEmails: number;
    readonly stage1SpamCount: number;
    readonly stage1HamCount: number;
    readonly stage1SpamPct: number;
    readonly stage1HamPct: number;
    readonly splitStatus: string;
    readonly isLiveInboxTraffic: false;
    readonly exactDuplicatesExcluded: number;
    readonly whitespaceNormalizedNearDuplicateGroups: number;
    readonly crossSplitNearDuplicateOverlapGroups: number;
  };
}

export interface PublicGeneralGovernanceDocSummary {
  readonly title: string;
  readonly departmentId: string;
  readonly classificationLevel: 1 | 2;
  readonly documentType: "policy" | "procedure" | "handbook";
  readonly effectiveDate: string;
}

export interface EmailGovernanceAndBecResult {
  readonly status: "ready";
  readonly scope: EvidenceScope;
  readonly isAffectedByFilter: false;
  readonly nonFilteredScopeLabel: "Not filtered · Stage 2";
  readonly coverageGap: {
    readonly status: string;
    readonly kbInspectionStatus: string;
    readonly metricScope: string;
    readonly legalPlusSupportHighPriorityCount: number;
    readonly legalPlusSupportHighPrioritySharePct: number;
    readonly uncoveredOperationalDepartments: readonly string[];
    readonly departmentCoverageMatrix: EmailAnalyticsSnapshot["governanceAndCrossDomain"]["governanceDocCoverageGap"]["departmentCoverageMatrix"];
    readonly publicGeneralDocs: readonly PublicGeneralGovernanceDocSummary[];
    readonly excludedAboveCeilingPolicyCount: number;
    readonly summary: string;
    readonly classificationSecurityNote: string;
  };
  readonly bec: {
    readonly title: string;
    readonly isConfirmedFinancialLoss: false;
    readonly isConfirmedSystemBlocked: false;
    readonly spoofedDomainAllowlist: readonly string[];
    readonly totalBecAttempts: number;
    readonly shareOfStage2Pct: number;
    readonly shareOfStage2SpamPct: number;
    readonly singleAmountAttemptCount: number;
    readonly ambiguousAmountCount: number;
    readonly invalidAmountFormatCount: number;
    readonly noAmountCount: number;
    readonly validatedSingleAmountBecTotalUsd: number;
    readonly avgSingleAmountAttemptUsd: number;
    readonly minSingleAmountAttemptUsd: number;
    readonly maxSingleAmountAttemptUsd: number;
    readonly datasetLabelPriorityNote: string;
    readonly disclaimer: string;
    readonly cases: EmailAnalyticsSnapshot["stage2RoutingDev"]["becSpoofingAnalysis"]["cases"];
  };
}

export interface EnrichedSignalLiftRow {
  readonly signalKey: string;
  readonly label: string;
  readonly note: string;
  readonly spamCount: number;
  readonly spamPct: number;
  readonly hamCount: number;
  readonly hamPct: number;
  readonly liftRatio: number | null;
  /** Deterministic log10 bar width [0..100] preventing extreme outliers from crushing peers. */
  readonly logScalePct: number;
}

export interface EmailStage1SignalsResult {
  readonly status: "ready";
  readonly scope: EvidenceScope;
  readonly isAffectedByFilter: false;
  readonly nonFilteredScopeLabel: "Not filtered · Stage 1";
  readonly isLiveInboxTraffic: false;
  readonly totalEmails: number;
  readonly hamCount: number;
  readonly spamCount: number;
  readonly hamPct: number;
  readonly spamPct: number;
  readonly classBalance: EmailAnalyticsSnapshot["stage1SpamCorpus"]["classBalance"];
  readonly splitIntegrity: EmailAnalyticsSnapshot["stage1SpamCorpus"]["splitIntegrity"];
  readonly dataQuality: {
    readonly rawRowsRead: number;
    readonly validDeduplicatedRecords: number;
    readonly rejectedRows: number;
    readonly exactDuplicatesExcluded: number;
    readonly whitespaceNormalizedNearDuplicateGroups: number;
    readonly whitespaceNormalizedNearDuplicateExtraRows: number;
    readonly crossSplitNearDuplicateOverlapGroups: number;
  };
  readonly signalLift: readonly EnrichedSignalLiftRow[];
  readonly keywords: {
    readonly liftRankedTop15: EmailAnalyticsSnapshot["stage1SpamCorpus"]["keywords"]["liftRankedTop15"];
    readonly zeroHamExclusiveIndicators: EmailAnalyticsSnapshot["stage1SpamCorpus"]["keywords"]["zeroHamExclusiveIndicators"];
  };
}

function capitalizeLabel(value: string): string {
  if (value.length === 0) return value;
  if (value.toLowerCase() === "hr") return "HR";
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

function formatStage2SliceScope(filter: EmailSliceFilter): EvidenceScope {
  const isFiltered = filter.category !== "all" || filter.priority !== "all";
  if (!isFiltered) return EMAIL_STAGE2_SCOPE;

  const parts: string[] = [];
  const activeFilters: Record<string, string | number> = {};

  if (filter.category !== "all") {
    parts.push(capitalizeLabel(filter.category));
    activeFilters.category = filter.category;
  }
  if (filter.priority !== "all") {
    parts.push(`${capitalizeLabel(filter.priority)} Priority`);
    activeFilters.priority = filter.priority;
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

export function selectEmailFilterOptions(
  email: AnalyticsResult<EmailAnalyticsSnapshot>,
): EmailFilterOptions | { readonly status: "error"; readonly message: string } {
  if (email.status === "error") return email;

  return {
    status: "ready",
    categories: email.data.stage2RoutingDev.byCategory.map((c) => c.category),
    priorities: ["high", "medium", "low"],
  };
}

/**
 * Slices Stage 2 routing dev metrics using `snapshot.cube` by category and priority.
 * Never merges Stage 1 offline spam corpus (4,993 rows) into Stage 2 totals (300 rows).
 */
export function selectEmailStage2CubeSlice(
  email: AnalyticsResult<EmailAnalyticsSnapshot>,
  filter: EmailSliceFilter = DEFAULT_EMAIL_FILTER,
):
  | EmailStage2CubeSliceResult
  | { readonly status: "error"; readonly message: string } {
  if (email.status === "error") return email;

  const snapshot = email.data;
  const isFiltered = filter.category !== "all" || filter.priority !== "all";
  const scope = formatStage2SliceScope(filter);

  const matchingRows = snapshot.cube.filter((row) => {
    if (filter.category !== "all" && row.category !== filter.category) {
      return false;
    }
    if (filter.priority !== "all" && row.priority !== filter.priority) {
      return false;
    }
    return true;
  });

  let totalEmails = 0;
  let highPriorityCount = 0;
  let mediumPriorityCount = 0;
  let lowPriorityCount = 0;
  let attachmentCount = 0;
  let financePlusLegalAttachments = 0;

  const categoryAcc = new Map<
    string,
    {
      total: number;
      high: number;
      medium: number;
      low: number;
      attachments: number;
    }
  >();
  const domainAcc = new Map<string, number>();
  const sourceAcc = new Map<string, number>();

  for (const row of matchingRows) {
    totalEmails += row.count;
    if (row.priority === "high") highPriorityCount += row.count;
    else if (row.priority === "medium") mediumPriorityCount += row.count;
    else if (row.priority === "low") lowPriorityCount += row.count;

    if (row.hasAttachment) {
      attachmentCount += row.count;
      if (row.category === "finance" || row.category === "legal") {
        financePlusLegalAttachments += row.count;
      }
    }

    const existingCat = categoryAcc.get(row.category);
    if (existingCat) {
      existingCat.total += row.count;
      if (row.priority === "high") existingCat.high += row.count;
      else if (row.priority === "medium") existingCat.medium += row.count;
      else if (row.priority === "low") existingCat.low += row.count;
      if (row.hasAttachment) existingCat.attachments += row.count;
    } else {
      categoryAcc.set(row.category, {
        total: row.count,
        high: row.priority === "high" ? row.count : 0,
        medium: row.priority === "medium" ? row.count : 0,
        low: row.priority === "low" ? row.count : 0,
        attachments: row.hasAttachment ? row.count : 0,
      });
    }

    domainAcc.set(
      row.domainClass,
      (domainAcc.get(row.domainClass) ?? 0) + row.count,
    );
    sourceAcc.set(row.source, (sourceAcc.get(row.source) ?? 0) + row.count);
  }

  const isEmptySlice = totalEmails === 0;
  const stage2TotalEmails = snapshot.overview.stage2TotalEmails;
  const shareOfStage2Pct =
    stage2TotalEmails > 0
      ? roundHalfUp2((totalEmails / stage2TotalEmails) * 100)
      : 0;

  const highPriorityPct = !isEmptySlice
    ? roundHalfUp2((highPriorityCount / totalEmails) * 100)
    : null;
  const attachmentRatePct = !isEmptySlice
    ? roundHalfUp2((attachmentCount / totalEmails) * 100)
    : null;
  const financePlusLegalShareOfSliceAttachmentsPct =
    attachmentCount > 0
      ? roundHalfUp2((financePlusLegalAttachments / attachmentCount) * 100)
      : null;

  const canonicalCategoryOrder = snapshot.stage2RoutingDev.byCategory.map(
    (entry) => entry.category,
  );
  const orderedCategories: string[] = [...canonicalCategoryOrder];
  for (const cat of categoryAcc.keys()) {
    if (!orderedCategories.includes(cat)) {
      orderedCategories.push(cat);
    }
  }

  const byCategory: SlicedEmailCategoryRow[] = [];
  for (const category of orderedCategories) {
    const acc = categoryAcc.get(category);
    if (!acc || acc.total <= 0) continue;
    byCategory.push({
      category,
      total: acc.total,
      high: acc.high,
      medium: acc.medium,
      low: acc.low,
      highPriorityPct: roundHalfUp2((acc.high / acc.total) * 100),
      attachments: acc.attachments,
      attachmentPct: roundHalfUp2((acc.attachments / acc.total) * 100),
      shareOfSlicePct: roundHalfUp2((acc.total / totalEmails) * 100),
    });
  }

  const canonicalDomainOrder =
    snapshot.stage2RoutingDev.senderDomainClassification.map(
      (entry) => entry.domainClass,
    );
  const orderedDomains: string[] = [...canonicalDomainOrder];
  for (const domainClass of domainAcc.keys()) {
    if (!orderedDomains.includes(domainClass)) {
      orderedDomains.push(domainClass);
    }
  }

  const senderDomains: SlicedSenderDomainRow[] = orderedDomains.map(
    (domainClass) => {
      const count = domainAcc.get(domainClass) ?? 0;
      return {
        domainClass,
        count,
        shareOfSlicePct: !isEmptySlice
          ? roundHalfUp2((count / totalEmails) * 100)
          : null,
      };
    },
  );

  const sourceBreakdown: SlicedEmailSourceRow[] = Array.from(
    sourceAcc.entries(),
  )
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([source, count]) => ({
      source,
      count,
      shareOfSlicePct: !isEmptySlice
        ? roundHalfUp2((count / totalEmails) * 100)
        : null,
    }));

  return {
    status: "ready",
    filter,
    isFiltered,
    isEmptySlice,
    isLiveInboxTraffic: false,
    hasTimestamps: false,
    scope,
    totalEmails,
    stage2TotalEmails,
    shareOfStage2Pct,
    highPriorityCount,
    mediumPriorityCount,
    lowPriorityCount,
    highPriorityPct,
    attachmentCount,
    attachmentRatePct,
    financePlusLegalAttachments,
    financePlusLegalShareOfSliceAttachmentsPct,
    isOcrWorkloadProof: false,
    attachmentNote: snapshot.stage2RoutingDev.attachmentDistribution.note,
    byCategory,
    senderDomains,
    sourceBreakdown,
  };
}

/** Band 1 KPI selector preserving strict separation between sliceable Stage 2, full Stage 2 BEC, and full Stage 1 corpus. */
export function selectEmailKpis(
  email: AnalyticsResult<EmailAnalyticsSnapshot>,
  filter: EmailSliceFilter = DEFAULT_EMAIL_FILTER,
): EmailKpisResult | { readonly status: "error"; readonly message: string } {
  if (email.status === "error") return email;

  const slice = selectEmailStage2CubeSlice(email, filter);
  if (slice.status === "error") return slice;

  const ov = email.data.overview;
  const bec = email.data.stage2RoutingDev.becSpoofingAnalysis;
  const stage1Dq = email.data.dataQuality.stage1SpamCorpus;

  return {
    status: "ready",
    isFiltered: slice.isFiltered,
    scope: slice.scope,
    routedQueue: {
      totalEmails: slice.totalEmails,
      stage2TotalEmails: slice.stage2TotalEmails,
      highPriorityCount: slice.highPriorityCount,
      highPriorityPct: slice.highPriorityPct,
      isFiltered: slice.isFiltered,
      isEmptySlice: slice.isEmptySlice,
      isLiveInboxTraffic: false,
    },
    attachmentRate: {
      attachmentCount: slice.attachmentCount,
      attachmentRatePct: slice.attachmentRatePct,
      financePlusLegalAttachments: slice.financePlusLegalAttachments,
      financePlusLegalShareOfSliceAttachmentsPct:
        slice.financePlusLegalShareOfSliceAttachmentsPct,
      isFiltered: slice.isFiltered,
      isEmptySlice: slice.isEmptySlice,
      isOcrWorkloadProof: false,
      note: slice.attachmentNote,
    },
    becAttempts: {
      isAffectedByFilter: false,
      nonFilteredScopeLabel: "Not filtered · Stage 2",
      totalBecAttempts: bec.totalBecAttempts,
      validatedSingleAmountBecTotalUsd: bec.validatedSingleAmountBecTotalUsd,
      avgSingleAmountAttemptUsd: bec.avgSingleAmountAttemptUsd,
      minSingleAmountAttemptUsd: bec.minSingleAmountAttemptUsd,
      maxSingleAmountAttemptUsd: bec.maxSingleAmountAttemptUsd,
      shareOfStage2Pct: bec.shareOfStage2Pct,
      shareOfStage2SpamPct: bec.shareOfStage2SpamPct,
      isConfirmedFinancialLoss: false,
      isConfirmedSystemBlocked: false,
      datasetLabelPriorityNote: bec.datasetLabelPriorityNote,
      disclaimer: bec.disclaimer,
    },
    spamCorpusRate: {
      isAffectedByFilter: false,
      nonFilteredScopeLabel: "Not filtered · Stage 1",
      stage1TotalEmails: ov.stage1TotalEmails,
      stage1SpamCount: ov.stage1SpamCount,
      stage1HamCount: ov.stage1HamCount,
      stage1SpamPct: ov.stage1SpamPct,
      stage1HamPct: ov.stage1HamPct,
      splitStatus: ov.stage1SplitTargetCheckStatus,
      isLiveInboxTraffic: false,
      exactDuplicatesExcluded: stage1Dq.exactDuplicatesExcluded,
      whitespaceNormalizedNearDuplicateGroups:
        stage1Dq.whitespaceNormalizedNearDuplicateGroups,
      crossSplitNearDuplicateOverlapGroups:
        stage1Dq.crossSplitNearDuplicateOverlapGroups,
    },
  };
}

/** Full Stage 2 governance coverage gap (EML-V02) and BEC spoofing attempts (EML-A05). */
export function selectEmailGovernanceAndBec(
  email: AnalyticsResult<EmailAnalyticsSnapshot>,
):
  | EmailGovernanceAndBecResult
  | { readonly status: "error"; readonly message: string } {
  if (email.status === "error") return email;

  const gap = email.data.governanceAndCrossDomain.governanceDocCoverageGap;
  const bec = email.data.stage2RoutingDev.becSpoofingAnalysis;

  const publicGeneralDocs: PublicGeneralGovernanceDocSummary[] =
    gap.publicGeneralGovernanceDocsL1ToL2.map((doc) => ({
      title: doc.title,
      departmentId: doc.departmentId,
      classificationLevel: doc.classificationLevel,
      documentType: doc.documentType,
      effectiveDate: doc.effectiveDate,
    }));

  const sortedCases = [...bec.cases].sort((a, b) =>
    a.emailId.localeCompare(b.emailId),
  );

  return {
    status: "ready",
    scope: EMAIL_STAGE2_SCOPE,
    isAffectedByFilter: false,
    nonFilteredScopeLabel: "Not filtered · Stage 2",
    coverageGap: {
      status: gap.status,
      kbInspectionStatus: gap.kbInspectionStatus,
      metricScope: gap.metricScope,
      legalPlusSupportHighPriorityCount: gap.legalPlusSupportHighPriorityCount,
      legalPlusSupportHighPrioritySharePct:
        gap.legalPlusSupportHighPrioritySharePct,
      uncoveredOperationalDepartments: [...gap.uncoveredOperationalDepartments],
      departmentCoverageMatrix: [...gap.departmentCoverageMatrix],
      publicGeneralDocs,
      excludedAboveCeilingPolicyCount: gap.excludedAboveCeilingPolicyCount,
      summary: gap.summary,
      classificationSecurityNote: gap.classificationSecurityNote,
    },
    bec: {
      title: bec.title,
      isConfirmedFinancialLoss: false,
      isConfirmedSystemBlocked: false,
      spoofedDomainAllowlist: [...bec.spoofedDomainAllowlist],
      totalBecAttempts: bec.totalBecAttempts,
      shareOfStage2Pct: bec.shareOfStage2Pct,
      shareOfStage2SpamPct: bec.shareOfStage2SpamPct,
      singleAmountAttemptCount: bec.singleAmountAttemptCount,
      ambiguousAmountCount: bec.ambiguousAmountCount,
      invalidAmountFormatCount: bec.invalidAmountFormatCount,
      noAmountCount: bec.noAmountCount,
      validatedSingleAmountBecTotalUsd: bec.validatedSingleAmountBecTotalUsd,
      avgSingleAmountAttemptUsd: bec.avgSingleAmountAttemptUsd,
      minSingleAmountAttemptUsd: bec.minSingleAmountAttemptUsd,
      maxSingleAmountAttemptUsd: bec.maxSingleAmountAttemptUsd,
      datasetLabelPriorityNote: bec.datasetLabelPriorityNote,
      disclaimer: bec.disclaimer,
      cases: sortedCases,
    },
  };
}

/** Full Stage 1 offline spam corpus diagnostics, log-scaled signal lifts (EML-A01), and keywords (EML-A02). */
export function selectEmailStage1Signals(
  email: AnalyticsResult<EmailAnalyticsSnapshot>,
):
  | EmailStage1SignalsResult
  | { readonly status: "error"; readonly message: string } {
  if (email.status === "error") return email;

  const ov = email.data.overview;
  const stage1 = email.data.stage1SpamCorpus;
  const dq = email.data.dataQuality.stage1SpamCorpus;

  const sortedSignals = [...stage1.signalLift].sort((a, b) => {
    if (a.liftRatio === null && b.liftRatio === null) {
      return a.signalKey.localeCompare(b.signalKey);
    }
    if (a.liftRatio === null) return 1;
    if (b.liftRatio === null) return -1;
    return b.liftRatio - a.liftRatio || a.signalKey.localeCompare(b.signalKey);
  });

  const maxLog = sortedSignals.reduce((max, item) => {
    if (item.liftRatio === null || item.liftRatio <= 0) return max;
    return Math.max(max, Math.log10(1 + item.liftRatio));
  }, 0);

  const signalLift: EnrichedSignalLiftRow[] = sortedSignals.map((item) => {
    const rawLog =
      item.liftRatio !== null && item.liftRatio > 0
        ? Math.log10(1 + item.liftRatio)
        : 0;
    const logScalePct =
      maxLog > 0 && rawLog > 0 ? roundHalfUp2((rawLog / maxLog) * 100) : 0;

    return {
      signalKey: item.signalKey,
      label: item.label,
      note: item.note,
      spamCount: item.spamCount,
      spamPct: item.spamPct,
      hamCount: item.hamCount,
      hamPct: item.hamPct,
      liftRatio: item.liftRatio,
      logScalePct,
    };
  });

  return {
    status: "ready",
    scope: EMAIL_STAGE1_SCOPE,
    isAffectedByFilter: false,
    nonFilteredScopeLabel: "Not filtered · Stage 1",
    isLiveInboxTraffic: false,
    totalEmails: ov.stage1TotalEmails,
    hamCount: ov.stage1HamCount,
    spamCount: ov.stage1SpamCount,
    hamPct: ov.stage1HamPct,
    spamPct: ov.stage1SpamPct,
    classBalance: [...stage1.classBalance],
    splitIntegrity: stage1.splitIntegrity,
    dataQuality: {
      rawRowsRead: dq.rawRowsRead,
      validDeduplicatedRecords: dq.validDeduplicatedRecords,
      rejectedRows: dq.rejectedRows,
      exactDuplicatesExcluded: dq.exactDuplicatesExcluded,
      whitespaceNormalizedNearDuplicateGroups:
        dq.whitespaceNormalizedNearDuplicateGroups,
      whitespaceNormalizedNearDuplicateExtraRows:
        dq.whitespaceNormalizedNearDuplicateExtraRows,
      crossSplitNearDuplicateOverlapGroups:
        dq.crossSplitNearDuplicateOverlapGroups,
    },
    signalLift,
    keywords: {
      liftRankedTop15: [...stage1.keywords.liftRankedTop15],
      zeroHamExclusiveIndicators: [
        ...stage1.keywords.zeroHamExclusiveIndicators,
      ],
    },
  };
}

/**
 * Filter-aware evidence map consumable by both EmailDashboardView and Data Copilot.
 * Stage 2 cube-sliceable metrics reflect the active filter scope; Stage 1, BEC, and
 * governance metrics explicitly preserve their full-snapshot scopes and value types.
 */
export function selectEmailEvidenceCatalog(
  email: AnalyticsResult<EmailAnalyticsSnapshot>,
  filter: EmailSliceFilter = DEFAULT_EMAIL_FILTER,
):
  | {
      readonly status: "ready";
      readonly activeScope: EvidenceScope;
      readonly byId: Readonly<Record<string, MetricEvidence>>;
    }
  | { readonly status: "error"; readonly message: string } {
  if (email.status === "error") return email;

  const slice = selectEmailStage2CubeSlice(email, filter);
  if (slice.status === "error") return slice;

  const ov = email.data.overview;
  const bec = email.data.stage2RoutingDev.becSpoofingAnalysis;
  const gap = email.data.governanceAndCrossDomain.governanceDocCoverageGap;
  const stage1Dq = email.data.dataQuality.stage1SpamCorpus;
  const stage2Dq = email.data.dataQuality.stage2RoutingDev;

  const overrides: Record<string, MetricEvidenceOverride> = {
    "EML-S01": {
      summaryValue: `${ov.stage1SpamPct}% spam (${ov.stage1SpamCount.toLocaleString("en-US")} / ${ov.stage1TotalEmails.toLocaleString("en-US")} offline corpus)`,
      valueType: "actual",
      scope: EMAIL_STAGE1_SCOPE,
    },
    "EML-S02": {
      summaryValue: `${ov.stage1SplitTargetCheckStatus} (max class drift ${email.data.stage1SpamCorpus.splitIntegrity.maxClassBalanceDeviationPct}%)`,
      valueType: "actual",
      scope: EMAIL_STAGE1_SCOPE,
    },
    "EML-S03": {
      valueType: "actual",
      scope: EMAIL_STAGE1_SCOPE,
    },
    "EML-S04": {
      summaryValue: !slice.isEmptySlice
        ? `${slice.totalEmails.toLocaleString("en-US")} routed dev emails across ${slice.byCategory.length} categories`
        : "Unavailable for empty slice",
      valueType: !slice.isEmptySlice ? "actual" : "unavailable",
      scope: slice.scope,
    },
    "EML-S05": {
      summaryValue:
        slice.highPriorityPct !== null
          ? `${slice.highPriorityCount} high (${slice.highPriorityPct}%), ${slice.mediumPriorityCount} medium, ${slice.lowPriorityCount} low`
          : "Unavailable for empty slice",
      valueType: slice.highPriorityPct !== null ? "actual" : "unavailable",
      scope: slice.scope,
    },
    "EML-S06": {
      summaryValue:
        slice.attachmentRatePct !== null
          ? `${slice.attachmentRatePct}% (${slice.attachmentCount} / ${slice.totalEmails} emails; presence flag only)`
          : "Unavailable for empty slice",
      valueType: slice.attachmentRatePct !== null ? "actual" : "unavailable",
      scope: slice.scope,
    },
    "EML-S07": {
      summaryValue: !slice.isEmptySlice
        ? slice.senderDomains
            .map((d) => `${d.domainClass}: ${d.count}`)
            .join(" · ")
        : "Unavailable for empty slice",
      valueType: !slice.isEmptySlice ? "actual" : "unavailable",
      scope: slice.scope,
    },
    "EML-S08": {
      summaryValue: `Stage 1: ${stage1Dq.rejectedRows} rejected (${stage1Dq.crossSplitNearDuplicateOverlapGroups} cross-split near-dup overlaps) · Stage 2: ${stage2Dq.rawValidSchemaParityPct}% schema parity`,
      valueType: "actual",
      scope: EMAIL_CROSS_STAGE_SCOPE,
    },
    "EML-A01": {
      valueType: "actual",
      scope: EMAIL_STAGE1_SCOPE,
    },
    "EML-A02": {
      valueType: "actual",
      scope: EMAIL_STAGE1_SCOPE,
    },
    "EML-A03": {
      summaryValue: !slice.isEmptySlice
        ? `${slice.highPriorityCount} high-priority emails across ${slice.byCategory.length} categories`
        : "Unavailable for empty slice",
      valueType: !slice.isEmptySlice ? "actual" : "unavailable",
      scope: slice.scope,
    },
    "EML-A04": {
      summaryValue:
        slice.financePlusLegalShareOfSliceAttachmentsPct !== null
          ? `Finance + Legal: ${slice.financePlusLegalAttachments} / ${slice.attachmentCount} attachments (${slice.financePlusLegalShareOfSliceAttachmentsPct}%)`
          : "No attachments in active slice",
      valueType:
        slice.financePlusLegalShareOfSliceAttachmentsPct !== null
          ? "actual"
          : "unavailable",
      scope: slice.scope,
    },
    "EML-A05": {
      summaryValue: `${formatUsdExact(bec.validatedSingleAmountBecTotalUsd)} across ${bec.totalBecAttempts} BEC attempts (attempted wire amounts — not confirmed loss)`,
      valueType: "reported_signal",
      scope: EMAIL_STAGE2_SCOPE,
    },
    "EML-A06": {
      valueType: "reported_signal",
      scope: EMAIL_STAGE2_SCOPE,
    },
    "EML-A07": {
      valueType: "actual",
      scope: EMAIL_STAGE2_SCOPE,
    },
    "EML-V01": {
      valueType: "reported_signal",
      scope: EMAIL_STAGE2_SCOPE,
    },
    "EML-V02": {
      summaryValue: `Legal + Support account for ${gap.legalPlusSupportHighPrioritySharePct}% (${gap.legalPlusSupportHighPriorityCount}/${ov.stage2HighPriorityCount}) of high-priority emails with 0 L1–L2 governance docs`,
      valueType: "actual",
      scope: EMAIL_STAGE2_SCOPE,
    },
  };

  const byId = buildEvidenceMapFromCatalog(
    email.data.insightCatalog,
    "email",
    EMAIL_STAGE2_SCOPE,
    overrides,
  );

  return {
    status: "ready",
    activeScope: slice.scope,
    byId,
  };
}