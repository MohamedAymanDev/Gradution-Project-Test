import { useId, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import { DisclosureBanner } from "../../components/DisclosureBanner";
import {
  formatAdaptivePct,
  formatInt,
  formatPct,
} from "../../lib/formatters";
import {
  type HrEmailAndGovernanceResult,
  type HrQualificationsAndDensityResult,
} from "../../selectors/hrSelectors";

export interface HrGovernanceAndQualificationsBandProps {
  readonly emailAndGovernance: HrEmailAndGovernanceResult;
  readonly qualifications: HrQualificationsAndDensityResult;
  readonly isFiltered: boolean;
  readonly formatLayoutLabel: (
    layoutFamily: string,
    fallbackLabel: string,
  ) => string;
}

type RequestsAndPolicyTab = "requests" | "policies";
type QualificationsTab = "degrees" | "certifications" | "depth";

const QUALIFICATIONS_DEFAULT_VISIBLE_ROWS = 5;

const HR_SCOPE_BADGE_MAP: Readonly<Record<string, string>> = {
  "Not filtered · Resume Corpus": "Not filtered · CV Pool",
  "Not filtered · Dev Emails": "Not filtered · Sample Queue",
};

function formatHrScopeBadgeLabel(rawLabel: string): string {
  return HR_SCOPE_BADGE_MAP[rawLabel] ?? rawLabel;
}

const HR_REQUEST_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  "Application for Senior AI Engineer Role": "Senior AI Engineer Applications",
  "Final Offer Approval for Candidate #XXXX": "Final Offer Approvals",
  "Medical Leave Request - Nov 25 to Nov 28": "Medical Leave Requests",
  "Question About Dental & Vision Benefits":
    "Dental & Vision Benefits Inquiries",
  "Salary Verification Letter Request": "Salary Verification Letters",
};

function formatHrRequestCategoryLabel(rawIntent: string): string {
  return HR_REQUEST_CATEGORY_LABELS[rawIntent] ?? rawIntent;
}

function summarizePolicyCoverage(title: string, rawCoverage: string): string {
  if (title === "Employee Leave & Attendance Policy") {
    return "Partial — 8 sample leave emails; no live HRIS leave balances";
  }
  if (
    title ===
    "Recruitment, CV Screening & Onboarding Standard Operating Procedure"
  ) {
    return "Partial — 2,050 CVs & 16 sample emails; no job descriptions or hiring-stage timestamps";
  }
  return rawCoverage;
}

function formatAdaptiveDecimal(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const normalized = Object.is(value, -0) ? 0 : value;
  return Number.isInteger(normalized)
    ? formatInt(normalized)
    : normalized.toFixed(1);
}

export function HrGovernanceAndQualificationsBand({
  emailAndGovernance,
  qualifications,
  isFiltered,
  formatLayoutLabel,
}: HrGovernanceAndQualificationsBandProps) {
  const govTabsId = useId();
  const qualTabsId = useId();

  const [govTab, setGovTab] = useState<RequestsAndPolicyTab>("requests");
  const [qualTab, setQualTab] = useState<QualificationsTab>("degrees");
  const [showAllDegrees, setShowAllDegrees] = useState(false);
  const [showAllCertifications, setShowAllCertifications] = useState(false);

  const govPanelId = `${govTabsId}-panel`;
  const requestsTabId = `${govTabsId}-tab-requests`;
  const policiesTabId = `${govTabsId}-tab-policies`;

  const qualPanelId = `${qualTabsId}-panel`;
  const degreesTabId = `${qualTabsId}-tab-degrees`;
  const certsTabId = `${qualTabsId}-tab-certifications`;
  const depthTabId = `${qualTabsId}-tab-depth`;

  const activeGovScopeLabel = formatHrScopeBadgeLabel(
    govTab === "requests"
      ? emailAndGovernance.emailQueue.nonFilteredScopeLabel
      : emailAndGovernance.governance.nonFilteredScopeLabel,
  );

  const medCheck = emailAndGovernance.emailQueue.medicalLeaveCheck;
  const excludedCount =
    emailAndGovernance.governance.excludedAboveCeilingPolicyCount;
  const excludedCountWord =
    excludedCount === 2 ? "Two" : formatInt(excludedCount);

  const visibleDegrees = showAllDegrees
    ? qualifications.degrees
    : qualifications.degrees.slice(0, QUALIFICATIONS_DEFAULT_VISIBLE_ROWS);

  const visibleCertifications = showAllCertifications
    ? qualifications.certifications
    : qualifications.certifications.slice(
        0,
        QUALIFICATIONS_DEFAULT_VISIBLE_ROWS,
      );

  const activeQualTabId =
    qualTab === "degrees"
      ? degreesTabId
      : qualTab === "certifications"
        ? certsTabId
        : depthTabId;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left (7 cols): HR Requests & Policy Readiness (Full Snapshot) */}
      <Card className="flex flex-col justify-between rounded-xl border-border-token-subtle bg-surface-card shadow-ag-sm lg:col-span-7">
        <div>
          <CardHeader className="gap-3 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle as="h3">
                  HR Requests &amp; Policy Readiness
                </CardTitle>
                <CardDescription className="mt-1">
                  {govTab === "requests"
                    ? `Category breakdown across ${formatInt(emailAndGovernance.emailQueue.totalHrEmails)} sample HR emails (undated).`
                    : `Public L1–L${emailAndGovernance.governance.staticPublicClassificationCeiling} HR policies mapped to available data and automation gaps.`}
                </CardDescription>
              </div>
              {isFiltered ? (
                <Badge variant="neutral" shape="tag" size="sm">
                  {activeGovScopeLabel}
                </Badge>
              ) : null}
            </div>

            <div className="border-t border-border-token-subtle/70 pt-3">
              <div
                role="tablist"
                aria-label="HR Requests and Policy Readiness view"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border-token-subtle bg-surface-subtle/80 p-1"
              >
                <button
                  id={requestsTabId}
                  role="tab"
                  type="button"
                  aria-selected={govTab === "requests"}
                  aria-controls={govPanelId}
                  onClick={() => setGovTab("requests")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    govTab === "requests"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Request Mix
                </button>
                <button
                  id={policiesTabId}
                  role="tab"
                  type="button"
                  aria-selected={govTab === "policies"}
                  aria-controls={govPanelId}
                  onClick={() => setGovTab("policies")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    govTab === "policies"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Policy Coverage
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div
              id={govPanelId}
              role="tabpanel"
              aria-labelledby={
                govTab === "requests" ? requestsTabId : policiesTabId
              }
              className="flex flex-col gap-3.5"
            >
              {govTab === "requests" ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-start font-sans text-xs">
                      <caption className="sr-only">
                        Sample HR email request categories, priority counts, and
                        attachments
                      </caption>
                      <thead>
                        <tr className="border-b border-border-token-subtle text-fg-secondary">
                          <th scope="col" className="py-2 pe-2 font-semibold">
                            Request Category
                          </th>
                          <th
                            scope="col"
                            className="px-2 py-2 text-end font-semibold"
                          >
                            Emails
                          </th>
                          <th
                            scope="col"
                            className="px-2 py-2 text-end font-semibold"
                          >
                            High
                          </th>
                          <th
                            scope="col"
                            className="px-2 py-2 text-end font-semibold"
                          >
                            Attachments
                          </th>
                          <th
                            scope="col"
                            className="py-2 ps-2 text-end font-semibold"
                          >
                            Origin
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-token-subtle/70 text-fg-primary">
                        {emailAndGovernance.emailQueue.intentMix.map((row) => {
                          const originLabel =
                            row.internalCount === row.count
                              ? "Internal"
                              : row.internalCount === 0
                                ? "External"
                                : `${formatInt(row.internalCount)} int`;
                          return (
                            <tr key={row.normalizedIntent}>
                              <td className="py-2.5 pe-2 font-medium text-fg-primary">
                                {formatHrRequestCategoryLabel(
                                  row.normalizedIntent,
                                )}
                              </td>
                              <td className="px-2 py-2.5 text-end font-mono tabular-nums">
                                <span className="font-semibold text-fg-primary">
                                  {formatInt(row.count)}
                                </span>{" "}
                                <span className="font-sans text-fg-muted">
                                  ({formatAdaptivePct(row.sharePct, 1)})
                                </span>
                              </td>
                              <td className="px-2 py-2.5 text-end font-mono tabular-nums text-fg-secondary">
                                {formatInt(row.highPriorityCount)}
                              </td>
                              <td className="px-2 py-2.5 text-end font-mono tabular-nums text-fg-secondary">
                                {formatInt(row.attachmentCount)}
                              </td>
                              <td className="py-2.5 ps-2 text-end text-fg-secondary">
                                {originLabel}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <DisclosureBanner
                    variant="warning"
                    title={`Medical Leave Samples (${formatInt(medCheck.withAttachmentCount)}/${formatInt(medCheck.matchedMedicalLeaveEmails)} with attachment)`}
                    description="Confirms files were attached in sample emails only — does not verify leave duration, medical certificates, or live policy compliance."
                  />
                </>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-start font-sans text-xs">
                      <caption className="sr-only">
                        Public L1 to L2 HR policies mapped to current data
                        coverage and live tracking requirements
                      </caption>
                      <thead>
                        <tr className="border-b border-border-token-subtle text-fg-secondary">
                          <th scope="col" className="py-2 pe-3 font-semibold">
                            HR Policy
                          </th>
                          <th scope="col" className="px-2 py-2 font-semibold">
                            Policy Level
                          </th>
                          <th scope="col" className="px-2 py-2 font-semibold">
                            Current Data Coverage
                          </th>
                          <th scope="col" className="py-2 ps-2 font-semibold">
                            Needed for Live Tracking
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-token-subtle/70 text-fg-primary">
                        {emailAndGovernance.governance.policyCoverageMatrix.map(
                          (row) => (
                            <tr key={row.title} className="align-top">
                              <td className="py-2.5 pe-3">
                                <div className="font-semibold text-fg-primary">
                                  {row.title}
                                </div>
                                <div className="mt-0.5 capitalize text-fg-muted">
                                  {row.documentType}
                                </div>
                              </td>
                              <td className="px-2 py-2.5">
                                <Badge variant="gold" shape="pill" size="sm">
                                  L{row.classificationLevel}
                                </Badge>
                              </td>
                              <td
                                className="px-2 py-2.5 leading-relaxed text-fg-secondary"
                                title={row.observableDataCoveragePhase1}
                              >
                                {summarizePolicyCoverage(
                                  row.title,
                                  row.observableDataCoveragePhase1,
                                )}
                              </td>
                              <td className="py-2.5 ps-2 leading-relaxed text-fg-secondary">
                                {row.phase2Requirement}
                              </td>
                            </tr>
                          ),
                        )}
                      </tbody>
                    </table>
                  </div>

                  <DisclosureBanner
                    variant="info"
                    title={`Restricted Policies (${formatInt(excludedCount)} withheld)`}
                    description={`${excludedCountWord} L3–L4 HR policies are excluded from static snapshots (not nonexistent) and require role-based backend access.`}
                  />
                </>
              )}
            </div>
          </CardContent>
        </div>
      </Card>

      {/* Right (5 cols): Candidate Qualifications (Full Resume Corpus) */}
      <Card className="flex flex-col justify-between rounded-xl border-border-token-subtle bg-surface-card shadow-ag-sm lg:col-span-5">
        <div>
          <CardHeader className="gap-3 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle as="h3">Candidate Qualifications</CardTitle>
                <CardDescription className="mt-1">
                  {qualTab === "degrees"
                    ? `Most common academic degrees across ${formatInt(qualifications.corpusTotalCvs)} candidate CVs.`
                    : qualTab === "certifications"
                      ? `Most common training and certifications across ${formatInt(qualifications.corpusTotalCvs)} candidate CVs.`
                      : "Median skills, experience, and certifications by CV format."}
                </CardDescription>
              </div>
              {isFiltered ? (
                <Badge variant="neutral" shape="tag" size="sm">
                  {formatHrScopeBadgeLabel(
                    qualifications.nonFilteredScopeLabel,
                  )}
                </Badge>
              ) : null}
            </div>

            <div className="border-t border-border-token-subtle/70 pt-3">
              <div
                role="tablist"
                aria-label="Candidate Qualifications view"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border-token-subtle bg-surface-subtle/80 p-1"
              >
                <button
                  id={degreesTabId}
                  role="tab"
                  type="button"
                  aria-selected={qualTab === "degrees"}
                  aria-controls={qualPanelId}
                  onClick={() => setQualTab("degrees")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    qualTab === "degrees"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Degrees
                </button>
                <button
                  id={certsTabId}
                  role="tab"
                  type="button"
                  aria-selected={qualTab === "certifications"}
                  aria-controls={qualPanelId}
                  onClick={() => setQualTab("certifications")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    qualTab === "certifications"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Certifications
                </button>
                <button
                  id={depthTabId}
                  role="tab"
                  type="button"
                  aria-selected={qualTab === "depth"}
                  aria-controls={qualPanelId}
                  onClick={() => setQualTab("depth")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    qualTab === "depth"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Profile Depth
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div
              id={qualPanelId}
              role="tabpanel"
              aria-labelledby={activeQualTabId}
              className="flex flex-col gap-3"
            >
              {qualTab === "degrees" ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full table-fixed border-collapse text-start font-sans text-xs">
                      <caption className="sr-only">
                        Most common academic degrees across candidate CVs
                      </caption>
                      <thead>
                        <tr className="border-b border-border-token-subtle text-fg-secondary">
                          <th scope="col" className="py-2 pe-2 font-semibold">
                            Degree
                          </th>
                          <th
                            scope="col"
                            className="w-16 px-2 py-2 text-end font-semibold"
                          >
                            CVs
                          </th>
                          <th
                            scope="col"
                            className="w-16 py-2 ps-2 text-end font-semibold"
                          >
                            Share
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-token-subtle/70 text-fg-primary">
                        {visibleDegrees.map((row) => (
                          <tr key={row.degree}>
                            <td className="py-2 pe-2 align-top">
                              <div
                                className="line-clamp-2 font-sans text-xs leading-snug font-medium text-fg-primary"
                                title={row.degree}
                              >
                                {row.degree}
                              </div>
                            </td>
                            <td className="w-16 px-2 py-2 align-top text-end font-mono tabular-nums text-fg-secondary">
                              {formatInt(row.count)}
                            </td>
                            <td className="w-16 py-2 ps-2 align-top text-end font-mono font-semibold tabular-nums text-fg-primary">
                              {formatPct(row.shareOfCorpusPct, 1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {qualifications.degrees.length >
                  QUALIFICATIONS_DEFAULT_VISIBLE_ROWS ? (
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowAllDegrees((prev) => !prev)}
                        className="h-7 px-2.5 text-xs text-fg-link hover:text-fg-primary"
                      >
                        {showAllDegrees
                          ? "Show fewer"
                          : `Show all ${formatInt(qualifications.degrees.length)}`}
                      </Button>
                    </div>
                  ) : null}
                </>
              ) : qualTab === "certifications" ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full table-fixed border-collapse text-start font-sans text-xs">
                      <caption className="sr-only">
                        Most common professional certifications across candidate
                        CVs
                      </caption>
                      <thead>
                        <tr className="border-b border-border-token-subtle text-fg-secondary">
                          <th scope="col" className="py-2 pe-2 font-semibold">
                            Certification
                          </th>
                          <th
                            scope="col"
                            className="w-16 px-2 py-2 text-end font-semibold"
                          >
                            CVs
                          </th>
                          <th
                            scope="col"
                            className="w-16 py-2 ps-2 text-end font-semibold"
                          >
                            Share
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-token-subtle/70 text-fg-primary">
                        {visibleCertifications.map((row) => (
                          <tr key={row.certification}>
                            <td className="py-2 pe-2 align-top">
                              <div
                                className="line-clamp-2 font-sans text-xs leading-snug font-medium text-fg-primary"
                                title={row.certification}
                              >
                                {row.certification}
                              </div>
                            </td>
                            <td className="w-16 px-2 py-2 align-top text-end font-mono tabular-nums text-fg-secondary">
                              {formatInt(row.count)}
                            </td>
                            <td className="w-16 py-2 ps-2 align-top text-end font-mono font-semibold tabular-nums text-fg-primary">
                              {formatPct(row.shareOfCorpusPct, 1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {qualifications.certifications.length >
                  QUALIFICATIONS_DEFAULT_VISIBLE_ROWS ? (
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setShowAllCertifications((prev) => !prev)
                        }
                        className="h-7 px-2.5 text-xs text-fg-link hover:text-fg-primary"
                      >
                        {showAllCertifications
                          ? "Show fewer"
                          : `Show all ${formatInt(qualifications.certifications.length)}`}
                      </Button>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-start font-sans text-xs">
                    <caption className="sr-only">
                      Median skills, experience, certifications, and field
                      presence by CV format
                    </caption>
                    <thead>
                      <tr className="border-b border-border-token-subtle text-fg-secondary">
                        <th scope="col" className="py-2 pe-2 font-semibold">
                          CV Format
                        </th>
                        <th
                          scope="col"
                          className="px-2 py-2 text-end font-semibold"
                        >
                          Skills
                        </th>
                        <th
                          scope="col"
                          className="px-2 py-2 text-end font-semibold"
                        >
                          Exp
                        </th>
                        <th
                          scope="col"
                          className="px-2 py-2 text-end font-semibold"
                        >
                          Certs
                        </th>
                        <th
                          scope="col"
                          className="py-2 ps-2 text-end font-semibold"
                        >
                          Field Presence
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-token-subtle/70 text-fg-primary">
                      {qualifications.layoutDensity.map((row) => (
                        <tr key={row.layoutFamily}>
                          <td className="py-2 pe-2">
                            <div className="font-sans text-xs font-semibold whitespace-nowrap text-fg-primary">
                              {formatLayoutLabel(
                                row.layoutFamily,
                                row.layoutLabel,
                              )}
                            </div>
                            <div className="font-sans text-xs whitespace-nowrap text-fg-muted">
                              {formatInt(row.cvCount)} CVs
                            </div>
                          </td>
                          <td className="px-2 py-2 text-end font-mono tabular-nums text-fg-secondary">
                            {formatAdaptiveDecimal(
                              row.cleanedUniqueSkillMedian,
                            )}
                          </td>
                          <td className="px-2 py-2 text-end font-mono tabular-nums text-fg-secondary">
                            {formatAdaptiveDecimal(row.experienceMedian)}
                          </td>
                          <td className="px-2 py-2 text-end font-mono tabular-nums text-fg-secondary">
                            {formatAdaptiveDecimal(row.certificationsMedian)}
                          </td>
                          <td className="py-2 ps-2 text-end font-mono font-semibold tabular-nums text-fg-primary">
                            {formatAdaptivePct(
                              row.weightedFieldReadinessPct,
                              1,
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </CardContent>
        </div>
      </Card>
    </div>
  );
}
