import {
  ClipboardCheck,
  Code2,
  FileText,
  Mail,
  RotateCcw,
} from "lucide-react";
import { useId, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { ICON_STROKE_WIDTH } from "@/lib/layoutTokens";
import { ChartCard } from "../components/ChartCard";
import { DepartmentErrorState } from "../components/DepartmentErrorState";
import { KpiStatCard, type KpiBadgeSpec } from "../components/KpiStatCard";
import {
  formatAdaptivePct,
  formatInt,
  formatPct,
} from "../lib/formatters";
import {
  DEFAULT_HR_FILTER,
  selectHrCubeSlice,
  selectHrEmailAndGovernance,
  selectHrFilterOptions,
  selectHrKpis,
  selectHrQualificationsAndDensity,
  selectHrSkillsAndRubric,
  type HrSliceFilter,
} from "../selectors/hrSelectors";
import { type AnalyticsBundle } from "../services/analyticsLoader";
import { HrCorpusAndSkillsBand } from "./hr/HrCorpusAndSkillsBand";
import { HrGovernanceAndQualificationsBand } from "./hr/HrGovernanceAndQualificationsBand";

const EXECUTIVE_COHORT_LABELS: Readonly<Record<string, string>> = {
  "International Synthetic Cohort": "International Pool (Synthetic)",
  "Egypt Synthetic Cohort": "Egypt Pool (Synthetic)",
  "Real Kaggle Cohort (Location Unavailable)":
    "External Real CVs (Public Sample)",
};

const EXECUTIVE_FORMAT_LABELS: Readonly<Record<string, string>> = {
  template_1_to_6: "Standard Templates",
  undergrad_2page: "Graduate 2-Page",
  dense_tech_2page: "Dense Tech 2-Page",
  enhancv_2col: "2-Column Designer",
  real_kaggle: "External Real CVs",
};

const HR_SCOPE_BADGE_MAP: Readonly<Record<string, string>> = {
  "Not filtered · Resume Corpus": "Not filtered · CV Pool",
  "Not filtered · Dev Emails": "Not filtered · Sample Queue",
};

function formatHrScopeBadgeLabel(rawLabel: string): string {
  return HR_SCOPE_BADGE_MAP[rawLabel] ?? rawLabel;
}

function formatHrCohortDisplayLabel(cohort: string): string {
  return EXECUTIVE_COHORT_LABELS[cohort] ?? cohort;
}

function formatHrExecutiveFormatLabel(
  layoutFamily: string,
  fallbackLabel: string,
): string {
  return EXECUTIVE_FORMAT_LABELS[layoutFamily] ?? fallbackLabel;
}

function formatHrActiveScopeLabel(rawScopeLabel: string): string {
  let formatted = rawScopeLabel;
  for (const [rawCohort, cleanLabel] of Object.entries(
    EXECUTIVE_COHORT_LABELS,
  )) {
    if (formatted.includes(rawCohort)) {
      formatted = formatted.replace(rawCohort, cleanLabel);
    }
  }
  return formatted;
}

export interface HrDashboardViewProps {
  readonly status: "loading" | "ready";
  readonly bundle: AnalyticsBundle | null;
  readonly onRetry: () => void;
}

export function HrDashboardView({
  status,
  bundle,
  onRetry,
}: HrDashboardViewProps) {
  const uid = useId();
  const [filter, setFilter] = useState<HrSliceFilter>(DEFAULT_HR_FILTER);

  if (status === "loading" || !bundle) {
    return (
      <div
        className="flex flex-col gap-5"
        aria-label="Loading HR Department Overview"
      >
        <Card aria-busy="true" className="rounded-xl px-4 py-3 sm:px-5">
          <Skeleton className="h-8 w-full rounded-lg" />
        </Card>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiStatCard state="loading" label="Candidate CV Pool" />
          <KpiStatCard state="loading" label="Screening Readiness" />
          <KpiStatCard state="loading" label="Most Common Skill" />
          <KpiStatCard state="loading" label="HR Inbox Requests" />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <ChartCard
            title="CV Readiness by Format"
            state="loading"
            height={285}
            className="lg:col-span-7"
          />
          <ChartCard
            title="Talent Skills & Screening Fields"
            state="loading"
            height={285}
            className="lg:col-span-5"
          />
        </div>
      </div>
    );
  }

  const hrResult = bundle.hr;
  if (hrResult.status === "error") {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="sr-only">HR Department Overview</h2>
        <DepartmentErrorState
          title="HR Department Overview Unavailable"
          message={hrResult.message}
          onRetry={onRetry}
        />
      </div>
    );
  }

  const filterOptions = selectHrFilterOptions(hrResult);
  const slice = selectHrCubeSlice(hrResult, filter);
  const kpis = selectHrKpis(hrResult, filter);
  const skillsAndRubric = selectHrSkillsAndRubric(hrResult);
  const emailAndGovernance = selectHrEmailAndGovernance(hrResult);
  const qualifications = selectHrQualificationsAndDensity(hrResult);

  if (
    filterOptions.status === "error" ||
    slice.status === "error" ||
    kpis.status === "error" ||
    skillsAndRubric.status === "error" ||
    emailAndGovernance.status === "error" ||
    qualifications.status === "error"
  ) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="sr-only">HR Department Overview</h2>
        <DepartmentErrorState
          title="HR Department Overview Unavailable"
          message="HR selectors encountered an unexpected error."
          onRetry={onRetry}
        />
      </div>
    );
  }

  const cohortSelectId = `${uid}-cohort-filter`;
  const skillBucketSelectId = `${uid}-skills-per-cv-filter`;
  const activeScopeLabel = formatHrActiveScopeLabel(slice.scope.label);

  const piiStatusLabel =
    kpis.resumeCorpus.piiGuardStatus ===
    "passed_allowlist_and_heuristic_checks"
      ? "allowlist + heuristic screening passed"
      : kpis.resumeCorpus.piiGuardStatus;

  // KPI 1: Candidate CV Pool (Filtered Live)
  const poolSubtitle = kpis.resumeCorpus.isEmptySlice
    ? "No matching CVs"
    : kpis.resumeCorpus.isFiltered
      ? `${formatInt(kpis.resumeCorpus.activeLayoutFamiliesCount)} of ${formatInt(kpis.resumeCorpus.totalLayoutFamiliesCount)} formats shown`
      : `${formatInt(kpis.resumeCorpus.totalLayoutFamiliesCount)} CV formats · benchmark pool`;

  const poolSourceNote = kpis.resumeCorpus.isEmptySlice
    ? `Filtered CV benchmark view (${activeScopeLabel}): 0 matching CVs (${formatPct(slice.shareOfCorpusPct)} of benchmark pool). Reference dataset only — separate from HR Inbox Requests and not a live HRIS or ATS.`
    : kpis.resumeCorpus.isFiltered
      ? `Filtered CV benchmark view (${activeScopeLabel}): ${formatInt(kpis.resumeCorpus.totalCvs)} matching CVs (${formatPct(slice.shareOfCorpusPct)} of benchmark pool) across ${formatInt(kpis.resumeCorpus.activeLayoutFamiliesCount)} of ${formatInt(kpis.resumeCorpus.totalLayoutFamiliesCount)} formats (${piiStatusLabel}). Privacy safeguard: restricted to approved aggregate counts with automated personal-data screening. Reference dataset — separate from HR Inbox Requests and not a live HRIS or ATS.`
      : `CV parsing benchmark pool: ${formatInt(kpis.resumeCorpus.totalCvs)} candidate CVs across ${formatInt(kpis.resumeCorpus.totalLayoutFamiliesCount)} formats (${formatInt(kpis.resumeCorpus.syntheticCvCount)} standardized synthetic CVs and ${formatInt(kpis.resumeCorpus.realKaggleCvCount)} external real Kaggle CVs; ${piiStatusLabel}). Privacy safeguard: restricted to approved aggregate counts with automated personal-data screening. Reference dataset — separate from HR Inbox Requests and not a live HRIS or ATS.`;

  // KPI 2: Screening Readiness — Honest Weighted Field Presence & Partial-Only Headline
  const rr = kpis.rubricReadiness;
  const readinessPrimaryValue = rr.isEmptySlice
    ? "—"
    : rr.isPartialOnlySlice
      ? `${formatInt(rr.completeRubricCount)} / ${formatInt(kpis.resumeCorpus.totalCvs)}`
      : rr.completeRubricPct !== null
        ? formatAdaptivePct(rr.completeRubricPct, 1)
        : "—";

  const readinessSubtitle = rr.isEmptySlice
    ? "No matching CVs"
    : rr.isPartialOnlySlice
      ? rr.weightedFieldReadinessPct !== null
        ? `${formatAdaptivePct(rr.weightedFieldReadinessPct, 1)} weighted field presence`
        : "Field presence only"
      : rr.isFiltered
        ? rr.weightedFieldReadinessPct !== null
          ? `${formatInt(rr.completeRubricCount)} / ${formatInt(kpis.resumeCorpus.totalCvs)} complete · ${formatAdaptivePct(rr.weightedFieldReadinessPct, 1)} field presence`
          : `${formatInt(rr.completeRubricCount)} / ${formatInt(kpis.resumeCorpus.totalCvs)} complete`
        : rr.weightedFieldReadinessPct !== null
          ? `${formatInt(rr.completeRubricCount)} complete · ${formatAdaptivePct(rr.weightedFieldReadinessPct, 1)} field presence`
          : `${formatInt(rr.completeRubricCount)} complete`;

  const readinessBadge: KpiBadgeSpec = rr.isEmptySlice
    ? { text: "No Matches", variant: "neutral" }
    : rr.isPartialOnlySlice
      ? { text: "Partial Fields Only", variant: "warning", dot: true }
      : { text: "Field Check Only", variant: "info" };

  const rubricWeights = rr.weights;

  return (
    <div className="flex flex-col gap-5">
      <h2 className="sr-only">HR Department Overview</h2>

      {/* Compact Single-Row Filter Bar */}
      <Card className="rounded-xl border-border-token-subtle bg-surface-card/95 px-4 py-3 shadow-ag-sm sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* CV Source Select */}
            <div className="flex items-center gap-2">
              <label
                htmlFor={cohortSelectId}
                className="font-sans text-xs font-medium text-fg-secondary"
              >
                CV Source
              </label>
              <select
                id={cohortSelectId}
                value={filter.cohortOrigin}
                onChange={(e) =>
                  setFilter((prev) => ({
                    ...prev,
                    cohortOrigin: e.target.value,
                  }))
                }
                className="min-h-8 rounded-md border border-border-token-input bg-surface-input px-2.5 py-1 font-sans text-xs font-medium text-fg-primary shadow-ag-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11"
              >
                <option value="all">All CV sources</option>
                {filterOptions.cohorts.map((cohort) => (
                  <option key={cohort} value={cohort}>
                    {formatHrCohortDisplayLabel(cohort)}
                  </option>
                ))}
              </select>
            </div>

            {/* Skills per CV Select */}
            <div className="flex items-center gap-2">
              <label
                htmlFor={skillBucketSelectId}
                className="font-sans text-xs font-medium text-fg-secondary"
              >
                Skills per CV
              </label>
              <select
                id={skillBucketSelectId}
                value={filter.skillCountBucket}
                onChange={(e) =>
                  setFilter((prev) => ({
                    ...prev,
                    skillCountBucket: e.target.value,
                  }))
                }
                className="min-h-8 rounded-md border border-border-token-input bg-surface-input px-2.5 py-1 font-sans text-xs font-medium text-fg-primary shadow-ag-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11"
              >
                <option value="all">All skill levels</option>
                {filterOptions.skillCountBuckets.map((bucket) => (
                  <option key={bucket} value={bucket}>
                    {`${bucket} skills`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {slice.isFiltered ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info" shape="pill" size="sm">
                {activeScopeLabel}
              </Badge>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setFilter(DEFAULT_HR_FILTER)}
                className="h-7 px-2.5 text-xs text-fg-link hover:text-fg-primary"
                leftIcon={
                  <RotateCcw
                    strokeWidth={ICON_STROKE_WIDTH.default}
                    className="h-3 w-3"
                  />
                }
              >
                Reset
              </Button>
            </div>
          ) : null}
        </div>
      </Card>

      {/* Band 1 — 4 Executive KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Candidate CV Pool (Filtered Live) */}
        <KpiStatCard
          state="ready"
          label="Candidate CV Pool"
          accentTone="navy"
          icon={
            <FileText
              strokeWidth={ICON_STROKE_WIDTH.default}
              className="h-4 w-4 text-navy-900"
            />
          }
          primaryValue={formatInt(kpis.resumeCorpus.totalCvs)}
          primaryMeta={poolSubtitle}
          badge={
            kpis.isFiltered
              ? { text: activeScopeLabel, variant: "info" }
              : { text: "Reference Dataset", variant: "neutral" }
          }
          sourceNote={poolSourceNote}
        />

        {/* KPI 2: Screening Readiness (Filtered Live) */}
        <KpiStatCard
          state="ready"
          label="Screening Readiness"
          accentTone={rr.isPartialOnlySlice ? "warning" : "info"}
          icon={
            <ClipboardCheck
              strokeWidth={ICON_STROKE_WIDTH.default}
              className={
                rr.isPartialOnlySlice
                  ? "h-4 w-4 text-status-warning-base"
                  : "h-4 w-4 text-status-info-base"
              }
            />
          }
          primaryValue={readinessPrimaryValue}
          primaryMeta={readinessSubtitle}
          badge={readinessBadge}
          sourceNote={`Exact required-field completeness (${rr.isFiltered ? activeScopeLabel : "Benchmark Pool"}): ${
            rr.completeRubricPct !== null
              ? `${formatPct(rr.completeRubricPct)} (${formatInt(rr.completeRubricCount)} of ${formatInt(kpis.resumeCorpus.totalCvs)} CVs include all required sections)`
              : "Unavailable for current filters"
          }${
            rr.weightedFieldReadinessPct !== null
              ? `; weighted field presence ${formatPct(rr.weightedFieldReadinessPct)}`
              : "; weighted field presence is omitted when filtering by skills per CV"
          }. Screening weights (${formatInt(rubricWeights.coreSkillsPct)}/${formatInt(rubricWeights.relevantExperiencePct)}/${formatInt(rubricWeights.projectImpactDescriptionsPct)}/${formatInt(rubricWeights.educationAndCertificationsPct)} across core skills, relevant experience, impact descriptions, and education/certifications). Measures field presence only — not candidate-to-job match scores.`}
        />

        {/* KPI 3: Most Common Skill (NEVER Filtered — Full Benchmark Pool) */}
        <KpiStatCard
          state="ready"
          label="Most Common Skill"
          accentTone="gold"
          icon={
            <Code2
              strokeWidth={ICON_STROKE_WIDTH.default}
              className="h-4 w-4 text-gold-700"
            />
          }
          primaryValue={kpis.topNormalizedSkill.skill?.trim() || "—"}
          primaryMeta={`${formatInt(kpis.topNormalizedSkill.cvCount)} CVs · ${formatAdaptivePct(kpis.topNormalizedSkill.cvSharePct, 1)} of benchmark pool`}
          badge={
            kpis.isFiltered
              ? {
                  text: formatHrScopeBadgeLabel(
                    kpis.topNormalizedSkill.nonFilteredScopeLabel,
                  ),
                  variant: "neutral",
                  shape: "tag",
                }
              : { text: "Skill Prevalence", variant: "gold" }
          }
          sourceNote={`Full-pool skill prevalence: ${kpis.topNormalizedSkill.skill?.trim() || "Unavailable"} appears in ${formatInt(kpis.topNormalizedSkill.cvCount)} of ${formatInt(kpis.resumeCorpus.corpusTotalCvs)} CVs (${formatPct(kpis.topNormalizedSkill.cvSharePct)}). Standardization consolidated ${formatInt(kpis.topNormalizedSkill.distinctRawSkillStrings)} raw skill entries into ${formatInt(kpis.topNormalizedSkill.distinctCleanedSkillStrings)} unique skills (${formatInt(kpis.topNormalizedSkill.cvsWithBrokenParenthesisTokens)} CVs needed formatting repair and ${formatInt(kpis.topNormalizedSkill.cvsWithWithinCvDuplicateSkills)} had duplicate entries removed; ${
            kpis.topNormalizedSkill.didTop20RankingChangeAfterRepair
              ? "Top 20 skill ranking changed after repair"
              : "Top 20 skill ranking unchanged after repair"
          }).`}
        />

        {/* KPI 4: HR Inbox Requests (NEVER Filtered — Undated Sample Queue) */}
        <KpiStatCard
          state="ready"
          label="HR Inbox Requests"
          accentTone="navy"
          icon={
            <Mail
              strokeWidth={ICON_STROKE_WIDTH.default}
              className="h-4 w-4 text-navy-900"
            />
          }
          primaryValue={formatInt(kpis.hrEmailDevQueue.totalHrEmails)}
          primaryMeta={
            kpis.isFiltered
              ? `${formatInt(kpis.hrEmailDevQueue.highPriorityCount)} high priority · sample queue, undated`
              : `${formatInt(kpis.hrEmailDevQueue.highPriorityCount)} high priority · ${formatAdaptivePct(kpis.hrEmailDevQueue.attachmentRatePct, 1)} with attachments`
          }
          badge={
            kpis.isFiltered
              ? {
                  text: formatHrScopeBadgeLabel(
                    kpis.hrEmailDevQueue.nonFilteredScopeLabel,
                  ),
                  variant: "neutral",
                  shape: "tag",
                }
              : { text: "Sample Queue · Undated", variant: "neutral" }
          }
          sourceNote={`Sample HR request queue: ${formatInt(kpis.hrEmailDevQueue.totalHrEmails)} emails (${formatInt(kpis.hrEmailDevQueue.highPriorityCount)} high, ${formatInt(kpis.hrEmailDevQueue.mediumPriorityCount)} medium, ${formatInt(kpis.hrEmailDevQueue.lowPriorityCount)} low priority; ${formatInt(kpis.hrEmailDevQueue.internalCount)} internal vs. ${formatInt(kpis.hrEmailDevQueue.externalCount)} external senders; ${formatInt(kpis.hrEmailDevQueue.attachmentCount)} with attachments, ${formatPct(kpis.hrEmailDevQueue.attachmentRatePct)}). Undated sample dataset — not live HR operations and strictly separate from Candidate CV Pool.`}
        />
      </div>

      {/* Band 2 — Live CV Readiness by Format & Talent Skills / Screening Fields */}
      <HrCorpusAndSkillsBand
        slice={slice}
        skillsAndRubric={skillsAndRubric}
        isFiltered={slice.isFiltered}
        activeScopeLabel={activeScopeLabel}
        formatLayoutLabel={formatHrExecutiveFormatLabel}
      />

      {/* Band 3 — Full-Snapshot HR Requests/Policy Readiness & Candidate Qualifications */}
      <HrGovernanceAndQualificationsBand
        emailAndGovernance={emailAndGovernance}
        qualifications={qualifications}
        isFiltered={slice.isFiltered}
        formatLayoutLabel={formatHrExecutiveFormatLabel}
      />
    </div>
  );
}
