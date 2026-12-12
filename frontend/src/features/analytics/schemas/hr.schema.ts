import { z } from "zod";
import {
  InputManifestEntrySchema,
  InsightCatalogEntrySchema,
  PublicPolicyDocL1ToL2Schema,
  STATIC_PUBLIC_CLASSIFICATION_CEILING,
} from "./common.schema";

const MinMedMaxSchema = z.object({
  min: z.number(),
  median: z.number(),
  max: z.number(),
});

const SkillRankSchema = z.object({
  skill: z.string(),
  cvCount: z.number().int().nonnegative(),
  cvSharePct: z.number(),
});

export const HR_ANALYTICS_SCHEMA_VERSION = "1.1.2" as const;

export const HrAnalyticsSchema = z.strictObject({
  schemaVersion: z.literal(HR_ANALYTICS_SCHEMA_VERSION),
  department: z.literal("hr"),
  generatedAt: z.string().min(1),
  buildMetadata: z.strictObject({
    deterministicMode: z.boolean(),
    staticPublicAssetClassificationCeiling: z.literal(
      STATIC_PUBLIC_CLASSIFICATION_CEILING,
    ),
    piiGuardStatus: z.literal("passed_allowlist_and_heuristic_checks"),
    piiGuardScopeAndLimitations: z.string(),
    datasetSeparationRule: z.string(),
    inputManifest: z.strictObject({
      resumeGroundTruthJson: InputManifestEntrySchema.nullable(),
      devEmails: InputManifestEntrySchema.nullable(),
      knowledgeDocsZip: InputManifestEntrySchema.nullable(),
    }),
    detectedInputFormats: z.strictObject({
      resumeGroundTruth: z.string(),
      devEmails: z.string(),
    }),
    timestampsAvailableInPhase1: z.boolean(),
    hrisOrAtsLiveDataAvailableInPhase1: z.boolean(),
  }),
  dataQuality: z.strictObject({
    resumeCorpus: z.strictObject({
      rawItemsRead: z.number().int().nonnegative(),
      validDeduplicatedCvs: z.number().int().nonnegative(),
      rejectedItems: z.number().int().nonnegative(),
      rejectionReasons: z.record(z.string(), z.number().int().nonnegative()),
      nonDictExperienceEntriesExcluded: z.number().int().nonnegative(),
      nonDictEducationEntriesExcluded: z.number().int().nonnegative(),
      exactFileDuplicatesExcluded: z.number().int().nonnegative(),
      conflictingFileDuplicateGroups: z.number().int().nonnegative(),
      conflictingFileDuplicateRowsExcluded: z.number().int().nonnegative(),
      identityCollisionsAggregateOnly: z.strictObject({
        duplicateNameExtraRows: z.number().int().nonnegative(),
        duplicateNonEmptyEmailExtraRows: z.number().int().nonnegative(),
        duplicateNonEmptyPhoneExtraRows: z.number().int().nonnegative(),
        emptyContactFields: z.record(z.string(), z.number().int().nonnegative()),
      }),
      skillNormalizationAudit: z.strictObject({
        rawSkillTotalOccurrences: z.number().int().nonnegative(),
        distinctRawSkillStrings: z.number().int().nonnegative(),
        distinctCleanedSkillStrings: z.number().int().nonnegative(),
        cvsWithWithinCvDuplicateSkills: z.number().int().nonnegative(),
        withinCvDuplicatedSkills: z.record(z.string(), z.number().int()),
        cvsWithBrokenParenthesisTokens: z.number().int().nonnegative(),
        repairedParenthesisPatterns: z.array(
          z.strictObject({
            originalFragmentCount: z.number().int(),
            originalSequence: z.array(z.string()),
            repairedToken: z.string(),
            occurrences: z.number().int(),
          }),
        ),
        unrepairedUnbalancedTokenCount: z.number().int().nonnegative(),
        unrepairedUnbalancedTokens: z.record(z.string(), z.number().int()),
      }),
    }),
    hrEmailDevQueue: z.strictObject({
      rawItemsRead: z.number().int().nonnegative(),
      validAllDeptRecords: z.number().int().nonnegative(),
      hrRecordsAccepted: z.number().int().nonnegative(),
      rejectedItems: z.number().int().nonnegative(),
      rejectionReasons: z.record(z.string(), z.number().int().nonnegative()),
    }),
    knowledgeBase: z.strictObject({
      kbInspectionStatus: z.string(),
      staticPublicClassificationCeiling: z.literal(
        STATIC_PUBLIC_CLASSIFICATION_CEILING,
      ),
      includedL1ToL2HrGovernanceDocs: z.number().int().nonnegative(),
      excludedAboveCeilingPolicyCount: z.number().int().nonnegative(),
      unclassifiedOrInvalidPolicyCount: z.number().int().nonnegative(),
      nonGovernanceDocTypeExcludedCount: z.number().int().nonnegative(),
    }),
  }),
  overview: z.object({
    totalResumeGroundTruthCvs: z.number().int().nonnegative(),
    layoutFamilyCount: z.number().int().nonnegative(),
    completeRubricRecordsCount: z.number().int().nonnegative(),
    completeRubricRecordsPct: z.number(),
    weightedFieldReadinessPct: z.number(),
    companyCompletenessCount: z.number().int().nonnegative(),
    companyCompletenessPct: z.number(),
    topCleanedDeduplicatedSkill: z.object({
      skill: z.string().nullable(),
      cvCount: z.number().int().nonnegative(),
      cvSharePct: z.number(),
    }),
    hrEmailDevQueueCount: z.number().int().nonnegative(),
    hrEmailHighPriorityCount: z.number().int().nonnegative(),
    hrEmailAttachmentRatePct: z.number(),
    piiGuardStatus: z.literal("passed_allowlist_and_heuristic_checks"),
  }),
  resumeCorpus: z.object({
    isLiveEmployeeOrAtsData: z.literal(false),
    layoutFamilies: z.array(
      z.object({
        layoutFamily: z.string(),
        cohortOrigin: z.string(),
        cvCount: z.number().int(),
        sharePct: z.number(),
        rawSkillCount: MinMedMaxSchema,
        cleanedUniqueSkillCount: MinMedMaxSchema,
        experienceEntries: MinMedMaxSchema,
        certificationsCount: MinMedMaxSchema,
        missingSummaryCount: z.number().int(),
        completeRubricCount: z.number().int(),
        completeRubricPct: z.number(),
        weightedFieldReadinessPct: z.number(),
      }),
    ),
    cohortAttribution: z.array(
      z.object({
        cohortOrigin: z.string(),
        cvCount: z.number().int(),
        sharePct: z.number(),
        locationAvailableCount: z.number().int(),
        locationMissingCount: z.number().int(),
      }),
    ),
    syntheticVsRealGap: z.object({
      syntheticCvCount: z.number().int(),
      syntheticSharePct: z.number(),
      syntheticCompleteRubricPct: z.number(),
      syntheticWeightedReadinessPct: z.number().nullable(),
      realKaggleCvCount: z.number().int(),
      realKaggleSharePct: z.number(),
      realKaggleCompleteRubricPct: z.number().nullable(),
      realKaggleWeightedReadinessPct: z.number().nullable(),
    }),
    rubricReadinessHr02: z.object({
      policyReference: z.string(),
      weights: z.object({
        coreSkillsPct: z.number(),
        relevantExperiencePct: z.number(),
        projectImpactDescriptionsPct: z.number(),
        educationAndCertificationsPct: z.number(),
      }),
      completeRubricRecords: z.object({
        count: z.number().int(),
        pct: z.number(),
        definition: z.string(),
        incompleteByLayoutFamily: z.record(z.string(), z.number().int()),
      }),
      weightedFieldReadiness: z.object({
        meanPct: z.number(),
        definition: z.string(),
      }),
      companyCompleteness: z.object({
        count: z.number().int(),
        pct: z.number(),
        definition: z.string(),
        incompleteByLayoutFamily: z.record(z.string(), z.number().int()),
      }),
      fieldPresenceCounts: z.record(z.string(), z.number().int()),
      note: z.string(),
    }),
    skillsAnalytics: z.object({
      pipelineStages: z.array(z.string()),
      compoundTokenNote: z.string(),
      top20AfterParenRepairAndDedup: z.array(SkillRankSchema),
      top20BeforeParenRepairDedupOnly: z.array(SkillRankSchema),
      top20SkillCoOccurrences: z.array(
        z.object({
          skillA: z.string(),
          skillB: z.string(),
          coOccurrenceCvCount: z.number().int(),
          sharePct: z.number(),
        }),
      ),
    }),
    experienceStructureByCohort: z.array(
      z.object({
        layoutFamily: z.string(),
        cvCount: z.number().int(),
        experienceCountDistribution: z.record(z.string(), z.number().int()),
        topTitles: z.array(z.object({ title: z.string(), count: z.number().int() })),
        topDurations: z.array(
          z.object({ duration: z.string(), count: z.number().int() }),
        ),
      }),
    ),
    educationAndCertifications: z.object({
      top15Degrees: z.array(z.object({ degree: z.string(), count: z.number().int() })),
      top15Institutions: z.array(
        z.object({ institution: z.string(), count: z.number().int() }),
      ),
      top15NormalizedCertifications: z.array(
        z.object({ certification: z.string(), count: z.number().int() }),
      ),
    }),
    templateDiversityAudit: z.array(
      z.object({
        layoutFamily: z.string(),
        cvCount: z.number().int(),
        uniqueSummaryCount: z.number().int(),
        summaryDiversityPct: z.number(),
        uniqueSkillSetCount: z.number().int(),
        skillSetDiversityPct: z.number(),
        uniqueExperienceTemplateCount: z.number().int(),
        experienceTemplateDiversityPct: z.number(),
      }),
    ),
  }),
  hrEmailDevQueue: z.object({
    status: z.string(),
    isLiveHrOperations: z.literal(false),
    hasTimestamps: z.literal(false),
    totalHrEmails: z.number().int(),
    priorityBreakdown: z.object({
      high: z.number().int(),
      medium: z.number().int(),
      low: z.number().int(),
    }),
    senderOriginBreakdown: z.object({
      internal: z.number().int(),
      external: z.number().int(),
    }),
    withAttachmentCount: z.number().int(),
    attachmentRatePct: z.number(),
    intentMix: z.array(
      z.object({
        normalizedIntent: z.string(),
        count: z.number().int(),
        sharePct: z.number(),
        highPriorityCount: z.number().int(),
        attachmentCount: z.number().int(),
        internalCount: z.number().int(),
      }),
    ),
    devSetPolicyChecks: z.object({
      hr01MedicalLeaveAttachmentCheck: z.object({
        label: z.string(),
        isLiveComplianceMetric: z.literal(false),
        matchedMedicalLeaveEmails: z.number().int(),
        withAttachmentCount: z.number().int(),
        attachmentPresencePct: z.number().nullable(),
        disclaimer: z.string(),
      }),
      hr02RecruitmentWorkflowSignals: z.object({
        label: z.string(),
        isLiveOperationalMetric: z.literal(false),
        slaStatus: z.string(),
        applicationEmailsDetected: z.number().int(),
        applicationEmailsWithAttachment: z.number().int(),
        offerApprovalEmailsDetected: z.number().int(),
        offerApprovalHighPriorityCount: z.number().int(),
        disclaimer: z.string(),
      }),
    }),
  }),
  governanceAndPolicyCoverage: z.strictObject({
    kbInspectionStatus: z.string(),
    staticPublicClassificationCeiling: z.literal(
      STATIC_PUBLIC_CLASSIFICATION_CEILING,
    ),
    publicHrPoliciesL1ToL2: z.array(PublicPolicyDocL1ToL2Schema),
    excludedAboveCeilingPolicyCount: z.number().int().nonnegative(),
    unclassifiedOrInvalidPolicyCount: z.number().int().nonnegative(),
    nonGovernanceDocTypeExcludedCount: z.number().int().nonnegative(),
    policyToDataCoverageMatrix: z.strictObject({
      status: z.string(),
      entries: z.array(
        z.strictObject({
          policyRef: z.string(),
          title: z.string(),
          classificationLevel: z.union([z.literal(1), z.literal(2)]),
          documentType: z.enum(["policy", "procedure", "handbook"]),
          observableDataCoveragePhase1: z.string(),
          phase2Requirement: z.string(),
        }),
      ),
      note: z.string(),
    }),
    classificationSecurityNote: z.string(),
  }),
  cube: z.array(
    z.object({
      layoutFamily: z.string(),
      cohortOrigin: z.string(),
      isCompleteRubric: z.boolean(),
      skillCountBucket: z.string(),
      cvCount: z.number().int(),
    }),
  ),
  insightCatalog: z.array(InsightCatalogEntrySchema),
});

export type HrAnalyticsSnapshot = z.infer<typeof HrAnalyticsSchema>;
