import { z } from "zod";
import {
  InputManifestEntrySchema,
  InsightCatalogEntrySchema,
  PublicPolicyDocL1ToL2Schema,
  STATIC_PUBLIC_CLASSIFICATION_CEILING,
} from "./common.schema";

const LengthDistStatsSchema = z.object({
  count: z.number().int().nonnegative(),
  mean: z.number(),
  median: z.number(),
  std: z.number(),
  p90: z.number(),
  min: z.number(),
  max: z.number(),
  skewness: z.number(),
});

export const EMAIL_ANALYTICS_SCHEMA_VERSION = "1.1.3" as const;

const GovernanceByDocTypeBreakdownSchema = z.strictObject({
  handbook: z.number().int().nonnegative(),
  policy: z.number().int().nonnegative(),
  procedure: z.number().int().nonnegative(),
});

const PublicGeneralGovernanceDocL1ToL2Schema = z.strictObject({
  ...PublicPolicyDocL1ToL2Schema.shape,
  departmentId: z.string().min(1),
});

export const EmailAnalyticsSchema = z.strictObject({
  schemaVersion: z.literal(EMAIL_ANALYTICS_SCHEMA_VERSION),
  department: z.literal("email"),
  generatedAt: z.string().min(1),
  buildMetadata: z.strictObject({
    deterministicMode: z.boolean(),
    staticPublicAssetClassificationCeiling: z.literal(
      STATIC_PUBLIC_CLASSIFICATION_CEILING,
    ),
    datasetSeparationRule: z.string(),
    inputManifest: z.strictObject({
      spamCsv: InputManifestEntrySchema.nullable(),
      devEmails: InputManifestEntrySchema.nullable(),
      knowledgeDocsZip: InputManifestEntrySchema.nullable(),
      financeSnapshotJson: InputManifestEntrySchema.nullable(),
    }),
    signalRegexDefinitions: z.record(z.string(), z.string()),
    keywordThresholds: z.strictObject({
      minSpamDocFreqPct: z.number(),
      minHamDocCountForLiftRanking: z.number().int(),
      zeroHamExclusiveMinSpamDocFreqPct: z.number(),
    }),
    domainAllowlists: z.strictObject({
      internalDomains: z.array(z.string()),
      spoofedBecDomains: z.array(z.string()),
    }),
    timestampsAvailableInPhase1: z.boolean(),
    modelPredictionsAvailableInPhase1: z.boolean(),
  }),
  dataQuality: z.strictObject({
    stage1SpamCorpus: z.strictObject({
      rawRowsRead: z.number().int().nonnegative(),
      validDeduplicatedRecords: z.number().int().nonnegative(),
      rejectedRows: z.number().int().nonnegative(),
      rejectionReasons: z.record(z.string(), z.number().int().nonnegative()),
      exactDuplicatesExcluded: z.number().int().nonnegative(),
      conflictingDuplicateGroupCount: z.number().int().nonnegative(),
      conflictingDuplicateRowsExcluded: z.number().int().nonnegative(),
      whitespaceNormalizedNearDuplicateGroups: z.number().int().nonnegative(),
      whitespaceNormalizedNearDuplicateExtraRows: z.number().int().nonnegative(),
      crossSplitNearDuplicateOverlapGroups: z.number().int().nonnegative(),
    }),
    stage2RoutingDev: z.strictObject({
      rawItemsRead: z.number().int().nonnegative(),
      validDeduplicatedRecords: z.number().int().nonnegative(),
      rejectedItems: z.number().int().nonnegative(),
      rejectionReasons: z.record(z.string(), z.number().int().nonnegative()),
      exactIdDuplicatesExcluded: z.number().int().nonnegative(),
      conflictingIdDuplicateGroupCount: z.number().int().nonnegative(),
      conflictingIdDuplicateRowsExcluded: z.number().int().nonnegative(),
      conflictingIdDuplicateSample: z.array(z.string()),
      rawValidSchemaParityPct: z.number(),
      acceptedRecordsCategoryDepartmentParityPct: z.number(),
      templateRepetitionReference: z.string(),
    }),
    knowledgeBase: z.strictObject({
      kbInspectionStatus: z.string(),
      staticPublicClassificationCeiling: z.literal(
        STATIC_PUBLIC_CLASSIFICATION_CEILING,
      ),
      excludedAboveCeilingPolicyCount: z.number().int().nonnegative(),
      unclassifiedOrInvalidPolicyCount: z.number().int().nonnegative(),
      nonGovernanceDocTypeExcludedCount: z.number().int().nonnegative(),
    }),
  }),
  overview: z.object({
    stage1TotalEmails: z.number().int().nonnegative(),
    stage1HamCount: z.number().int().nonnegative(),
    stage1SpamCount: z.number().int().nonnegative(),
    stage1HamPct: z.number(),
    stage1SpamPct: z.number(),
    stage1SplitTargetCheckStatus: z.string(),
    stage2TotalEmails: z.number().int().nonnegative(),
    stage2HighPriorityCount: z.number().int().nonnegative(),
    stage2HighPriorityPct: z.number(),
    stage2AttachmentCount: z.number().int().nonnegative(),
    stage2AttachmentPct: z.number(),
    stage2FinancePlusLegalAttachmentSharePct: z.number(),
    becAttemptCount: z.number().int().nonnegative(),
    validatedSingleAmountBecTotalUsd: z.number().nonnegative(),
    kbInspectionStatus: z.string(),
    uncoveredOperationalDepartmentsCount: z.number().int().nullable(),
  }),
  stage1SpamCorpus: z.object({
    isLiveInboxTraffic: z.literal(false),
    classBalance: z.array(
      z.object({
        label: z.enum(["ham", "spam"]),
        count: z.number().int(),
        sharePct: z.number(),
      }),
    ),
    splitIntegrity: z.object({
      expectedTargetsPct: z.record(z.string(), z.number()),
      tolerancePct: z.number(),
      maxSplitTargetDeviationPct: z.number(),
      maxClassBalanceDeviationPct: z.number(),
      status: z.string(),
      splits: z.array(
        z.object({
          split: z.string(),
          total: z.number().int(),
          ham: z.number().int(),
          spam: z.number().int(),
          sharePct: z.number(),
          expectedSharePct: z.number(),
          targetDeviationPct: z.number(),
          spamRatePct: z.number(),
          classBalanceDeviationPct: z.number(),
        }),
      ),
    }),
    lengthDistribution: z.object({
      charLength: z.object({
        ham: LengthDistStatsSchema,
        spam: LengthDistStatsSchema,
      }),
      wordCount: z.object({
        ham: LengthDistStatsSchema,
        spam: LengthDistStatsSchema,
      }),
    }),
    signalLift: z.array(
      z.object({
        signalKey: z.string(),
        label: z.string(),
        regex: z.string(),
        note: z.string(),
        spamCount: z.number().int(),
        spamPct: z.number(),
        hamCount: z.number().int(),
        hamPct: z.number(),
        liftRatio: z.number().nullable(),
      }),
    ),
    keywords: z.object({
      liftRankedTop15: z.array(
        z.object({
          keyword: z.string(),
          spamDocCount: z.number().int(),
          spamDocPct: z.number(),
          hamDocCount: z.number().int(),
          hamDocPct: z.number(),
          liftRatio: z.number(),
        }),
      ),
      zeroHamExclusiveIndicators: z.array(
        z.object({
          keyword: z.string(),
          spamDocCount: z.number().int(),
          spamDocPct: z.number(),
          hamDocCount: z.literal(0),
          hamDocPct: z.literal(0),
        }),
      ),
    }),
  }),
  stage2RoutingDev: z.object({
    isLiveInboxTraffic: z.literal(false),
    hasTimestamps: z.literal(false),
    byCategory: z.array(
      z.object({
        category: z.string(),
        count: z.number().int(),
        sharePct: z.number(),
        priorityBreakdown: z.object({
          high: z.number().int(),
          medium: z.number().int(),
          low: z.number().int(),
        }),
        highPriorityPct: z.number(),
        attachments: z.number().int(),
        attachmentPct: z.number(),
        internalCount: z.number().int(),
        externalCount: z.number().int(),
        externalHighPriorityCount: z.number().int(),
      }),
    ),
    prioritySummary: z.array(
      z.object({
        priority: z.enum(["high", "medium", "low"]),
        count: z.number().int(),
        sharePct: z.number(),
      }),
    ),
    attachmentDistribution: z.object({
      totalAttachments: z.number().int(),
      overallAttachmentPct: z.number(),
      financeAttachments: z.number().int(),
      legalAttachments: z.number().int(),
      financePlusLegalAttachments: z.number().int(),
      financePlusLegalShareOfAttachmentsPct: z.number(),
      highPriorityWithAttachmentCount: z.number().int(),
      highPriorityAttachmentPct: z.number(),
      note: z.string(),
    }),
    senderDomainClassification: z.array(
      z.object({
        domainClass: z.string(),
        count: z.number().int(),
        sharePct: z.number(),
      }),
    ),
    becSpoofingAnalysis: z.object({
      title: z.string(),
      isConfirmedFinancialLoss: z.literal(false),
      isConfirmedSystemBlocked: z.literal(false),
      spoofedDomainAllowlist: z.array(z.string()),
      totalBecAttempts: z.number().int(),
      shareOfStage2Pct: z.number(),
      shareOfStage2SpamPct: z.number(),
      singleAmountAttemptCount: z.number().int(),
      ambiguousAmountCount: z.number().int(),
      invalidAmountFormatCount: z.number().int(),
      noAmountCount: z.number().int(),
      validatedSingleAmountBecTotalUsd: z.number(),
      avgSingleAmountAttemptUsd: z.number(),
      minSingleAmountAttemptUsd: z.number(),
      maxSingleAmountAttemptUsd: z.number(),
      datasetLabelPriorityNote: z.string(),
      policyReferences: z.array(z.string()),
      disclaimer: z.string(),
      cases: z.array(
        z.object({
          emailId: z.string(),
          senderDomain: z.string(),
          subject: z.string(),
          assignedCategory: z.string(),
          assignedPriority: z.string(),
          hasAttachment: z.boolean(),
          amountStatus: z.string(),
          attemptedAmountUsd: z.number().nullable(),
        }),
      ),
    }),
    externalThreatDomains: z.array(
      z.object({
        senderDomain: z.string(),
        count: z.number().int(),
        shareOfSpamPct: z.number(),
        threatType: z.string(),
        isBecSpoofing: z.boolean(),
        uniqueSubjects: z.number().int(),
        sampleSubject: z.string(),
      }),
    ),
    templateDiversityAudit: z.array(
      z.object({
        category: z.string(),
        source: z.string(),
        recordCount: z.number().int(),
        uniqueSubjectCount: z.number().int(),
        uniqueBodyCount: z.number().int(),
        uniqueNormalizedTemplateCount: z.number().int(),
        subjectDiversityPct: z.number(),
        normalizedTemplateDiversityPct: z.number(),
        highTemplateRepetition: z.boolean(),
      }),
    ),
  }),
  governanceAndCrossDomain: z.strictObject({
    governanceDocCoverageGap: z.strictObject({
      metricScope: z.string(),
      kbInspectionStatus: z.string(),
      staticPublicClassificationCeiling: z.literal(
        STATIC_PUBLIC_CLASSIFICATION_CEILING,
      ),
      status: z.string(),
      allowedGovernanceDocTypes: z.array(
        z.enum(["policy", "procedure", "handbook"]),
      ),
      legalPlusSupportHighPriorityCount: z.number().int(),
      legalPlusSupportHighPrioritySharePct: z.number(),
      uncoveredOperationalDepartments: z.array(z.string()),
      departmentCoverageMatrix: z.array(
        z.strictObject({
          department: z.string(),
          stage2TotalEmails: z.number().int(),
          stage2HighPriorityEmails: z.number().int(),
          stage2HighPriorityPct: z.number(),
          l1ToL2GovernanceDocCount: z.number().int().nullable(),
          strictPolicyDocCount: z.number().int().nullable(),
          byDocumentType: GovernanceByDocTypeBreakdownSchema.nullable(),
          hasGovernanceCoverage: z.boolean().nullable(),
          hasStrictPolicyCoverage: z.boolean().nullable(),
        }),
      ),
      publicGeneralGovernanceDocsL1ToL2: z.array(
        PublicGeneralGovernanceDocL1ToL2Schema,
      ),
      excludedAboveCeilingPolicyCount: z.number().int().nonnegative(),
      unclassifiedOrInvalidPolicyCount: z.number().int().nonnegative(),
      nonGovernanceDocTypeExcludedCount: z.number().int().nonnegative(),
      observedL1ToL2DocTypes: z.record(z.string(), z.number().int().nonnegative()),
      summary: z.string(),
      classificationSecurityNote: z.string(),
    }),
    crossDomainScaleBenchmark: z.strictObject({
      status: z.string(),
      presentationTarget: z.literal("AI"),
      isTemporalComparison: z.literal(false),
      validatedSingleAmountBecTotalUsd: z.number(),
      financeAvgCompleteMonthSpendUsd: z.number().nullable(),
      becToAvgMonthlySpendRatioPct: z.number().nullable(),
      disclaimer: z.string(),
    }),
  }),
  cube: z.array(
    z.object({
      category: z.string(),
      priority: z.string(),
      domainClass: z.string(),
      hasAttachment: z.boolean(),
      source: z.string(),
      count: z.number().int(),
    }),
  ),
  insightCatalog: z.array(InsightCatalogEntrySchema),
});

export type EmailAnalyticsSnapshot = z.infer<typeof EmailAnalyticsSchema>;
