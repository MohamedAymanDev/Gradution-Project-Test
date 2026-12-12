import { FileText } from "lucide-react";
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
import { ICON_STROKE_WIDTH } from "@/lib/layoutTokens";
import { cn } from "@/lib/utils";
import { DisclosureBanner } from "../../components/DisclosureBanner";
import {
  formatAdaptivePct,
  formatCategoryDepartmentLabel,
  formatInt,
  formatPct,
  formatUsd,
} from "../../lib/formatters";
import {
  type EmailGovernanceAndBecResult,
  type EmailStage1SignalsResult,
} from "../../selectors/emailSelectors";

export interface EmailGovernanceAndSpamBandProps {
  readonly governance: EmailGovernanceAndBecResult;
  readonly stage1: EmailStage1SignalsResult;
  readonly isFiltered: boolean;
}

type GovernanceCardTab = "coverage" | "bec";
type Stage1CardTab = "signals" | "keywords";

const BEC_DEFAULT_VISIBLE_ROWS = 3;
const KEYWORDS_DEFAULT_VISIBLE_ROWS = 5;

const EMAIL_SCOPE_BADGE_MAP: Readonly<Record<string, string>> = {
  "Not filtered · Stage 2": "Not filtered · Routing Sample",
  "Not filtered · Stage 1": "Not filtered · Spam Dataset",
};

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formatIsoDateShort(raw: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return raw;
  const utcDate = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  return Number.isNaN(utcDate.getTime()) ? raw : SHORT_DATE_FORMATTER.format(utcDate);
}

function formatBecSampleId(rawId: string): string {
  return rawId.replace(/^dev_/i, "Sample #");
}

function formatEmailScopeBadgeLabel(rawLabel: string): string {
  return EMAIL_SCOPE_BADGE_MAP[rawLabel] ?? rawLabel;
}

function formatLiftRatio(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Undefined";
  const rounded = Number(value.toFixed(2));
  return `${rounded}x`;
}

export function EmailGovernanceAndSpamBand({
  governance,
  stage1,
  isFiltered,
}: EmailGovernanceAndSpamBandProps) {
  const govTabsId = useId();
  const stage1TabsId = useId();

  const [govTab, setGovTab] = useState<GovernanceCardTab>("coverage");
  const [showAllBec, setShowAllBec] = useState(false);

  const [stage1Tab, setStage1Tab] = useState<Stage1CardTab>("signals");
  const [showAllKeywords, setShowAllKeywords] = useState(false);

  const govPanelId = `${govTabsId}-panel`;
  const coverageTabId = `${govTabsId}-tab-coverage`;
  const becTabId = `${govTabsId}-tab-bec`;

  const stage1PanelId = `${stage1TabsId}-panel`;
  const signalsTabId = `${stage1TabsId}-tab-signals`;
  const keywordsTabId = `${stage1TabsId}-tab-keywords`;

  const totalMatrixHighPriority =
    governance.coverageGap.departmentCoverageMatrix.reduce(
      (sum, row) => sum + row.stage2HighPriorityEmails,
      0,
    );

  const visibleBecCases = showAllBec
    ? governance.bec.cases
    : governance.bec.cases.slice(0, BEC_DEFAULT_VISIBLE_ROWS);

  const allTopKeywords = stage1.keywords.liftRankedTop15;
  const visibleKeywords = showAllKeywords
    ? allTopKeywords
    : allTopKeywords.slice(0, KEYWORDS_DEFAULT_VISIBLE_ROWS);

  const leadingSignal = stage1.signalLift[0];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left (7 cols): Governance & BEC Risk (Full Stage 2 Snapshot) */}
      <Card className="flex flex-col justify-between rounded-xl border-border-token-subtle bg-surface-card shadow-ag-sm lg:col-span-7">
        <div>
          <CardHeader className="gap-3 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle as="h3">Governance &amp; BEC Risk</CardTitle>
                <CardDescription className="mt-1">
                  {govTab === "coverage"
                    ? "Public L1–L2 policy coverage compared with high-priority email volume by department."
                    : "Spoofed executive wire-transfer attempts found in the sample routing set."}
                </CardDescription>
              </div>
              {isFiltered ? (
                <Badge variant="neutral" shape="pill" size="sm">
                  {formatEmailScopeBadgeLabel(governance.nonFilteredScopeLabel)}
                </Badge>
              ) : null}
            </div>

            <div className="border-t border-border-token-subtle/70 pt-3">
              <div
                role="tablist"
                aria-label="Governance and BEC Risk view"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border-token-subtle bg-surface-subtle/80 p-1"
              >
                <button
                  id={coverageTabId}
                  role="tab"
                  type="button"
                  aria-selected={govTab === "coverage"}
                  aria-controls={govPanelId}
                  onClick={() => setGovTab("coverage")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    govTab === "coverage"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Policy Coverage Gap
                </button>
                <button
                  id={becTabId}
                  role="tab"
                  type="button"
                  aria-selected={govTab === "bec"}
                  aria-controls={govPanelId}
                  onClick={() => setGovTab("bec")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    govTab === "bec"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  BEC Attempts ({formatInt(governance.bec.totalBecAttempts)})
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div
              id={govPanelId}
              role="tabpanel"
              aria-labelledby={govTab === "coverage" ? coverageTabId : becTabId}
              className="flex flex-col gap-3.5"
            >
              {govTab === "coverage" ? (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-start font-sans text-xs">
                      <caption className="sr-only">
                        Department governance document coverage compared against
                        high-priority sample email volume
                      </caption>
                      <thead>
                        <tr className="border-b border-border-token-subtle text-fg-secondary">
                          <th scope="col" className="py-2 pe-2 font-semibold">
                            Department
                          </th>
                          <th
                            scope="col"
                            className="px-2 py-2 text-end font-semibold"
                          >
                            Routed
                          </th>
                          <th
                            scope="col"
                            className="px-2 py-2 text-end font-semibold"
                          >
                            Urgent Emails
                          </th>
                          <th
                            scope="col"
                            className="px-2 py-2 text-end font-semibold"
                          >
                            L1–L2 Docs
                          </th>
                          <th
                            scope="col"
                            className="py-2 ps-2 text-end font-semibold"
                          >
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-token-subtle/70 text-fg-primary">
                        {governance.coverageGap.departmentCoverageMatrix.map(
                          (row) => {
                            const isUncovered =
                              row.hasGovernanceCoverage === false;
                            return (
                              <tr
                                key={row.department}
                                className={cn(
                                  isUncovered && "bg-surface-subtle/65",
                                )}
                              >
                                <td className="py-2.5 pe-2 font-semibold text-fg-primary">
                                  {formatCategoryDepartmentLabel(
                                    row.department,
                                  )}
                                </td>
                                <td className="px-2 py-2.5 text-end font-mono tabular-nums text-fg-secondary">
                                  {formatInt(row.stage2TotalEmails)}
                                </td>
                                <td className="px-2 py-2.5 text-end font-mono tabular-nums">
                                  <span className="font-semibold text-fg-primary">
                                    {formatInt(row.stage2HighPriorityEmails)}
                                  </span>{" "}
                                  <span className="font-sans text-fg-muted">
                                    ({formatAdaptivePct(row.stage2HighPriorityPct, 1)})
                                  </span>
                                </td>
                                <td className="px-2 py-2.5 text-end font-mono font-semibold tabular-nums">
                                  {row.l1ToL2GovernanceDocCount !== null
                                    ? formatInt(row.l1ToL2GovernanceDocCount)
                                    : "—"}
                                </td>
                                <td className="py-2.5 ps-2 text-end">
                                  {isUncovered ? (
                                    <Badge
                                      variant="warning"
                                      dot
                                      shape="pill"
                                      size="sm"
                                    >
                                      Uncovered
                                    </Badge>
                                  ) : row.hasGovernanceCoverage === true ? (
                                    <Badge
                                      variant="success"
                                      shape="pill"
                                      size="sm"
                                    >
                                      Covered
                                    </Badge>
                                  ) : (
                                    <Badge
                                      variant="neutral"
                                      shape="pill"
                                      size="sm"
                                    >
                                      Unverified
                                    </Badge>
                                  )}
                                </td>
                              </tr>
                            );
                          },
                        )}
                      </tbody>
                    </table>
                  </div>

                  {governance.coverageGap.publicGeneralDocs.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <span className="font-sans text-xs font-semibold text-fg-secondary">
                        Published General L1–L2 Governance Documents
                      </span>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {governance.coverageGap.publicGeneralDocs.map((doc) => (
                          <div
                            key={`${doc.departmentId}-${doc.title}`}
                            className="flex items-start justify-between gap-2.5 rounded-lg border border-border-token-subtle/80 bg-surface-subtle/45 p-2.5"
                          >
                            <div className="flex min-w-0 items-start gap-2">
                              <FileText
                                aria-hidden="true"
                                strokeWidth={ICON_STROKE_WIDTH.default}
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy-900"
                              />
                              <div className="min-w-0">
                                <div className="font-sans text-xs font-semibold text-fg-primary">
                                  {doc.title}
                                </div>
                                <div className="mt-0.5 font-sans text-xs text-fg-muted">
                                  <span className="capitalize">
                                    {doc.documentType}
                                  </span>{" "}
                                  · Effective{" "}
                                  {formatIsoDateShort(doc.effectiveDate)}
                                </div>
                              </div>
                            </div>
                            <Badge variant="gold" shape="pill" size="sm">
                              L{doc.classificationLevel}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <DisclosureBanner
                    variant="warning"
                    title={`${formatAdaptivePct(governance.coverageGap.legalPlusSupportHighPrioritySharePct, 1)} Urgent Gap (${formatInt(governance.coverageGap.legalPlusSupportHighPriorityCount)}/${formatInt(totalMatrixHighPriority)})`}
                    description={`${governance.coverageGap.uncoveredOperationalDepartments.map(formatCategoryDepartmentLabel).join(" & ")} have 0 published L1–L2 policies; ${formatInt(governance.coverageGap.excludedAboveCeilingPolicyCount)} restricted L3–L4 policies are withheld and require role-based access.`}
                  />
                </>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-start font-sans text-xs">
                      <caption className="sr-only">
                        BEC spoofing attempts identified in sample routing
                        dataset
                      </caption>
                      <thead>
                        <tr className="border-b border-border-token-subtle text-fg-secondary">
                          <th scope="col" className="py-2 pe-2 font-semibold">
                            Case
                          </th>
                          <th scope="col" className="px-2 py-2 font-semibold">
                            Spoofed Sender &amp; Subject
                          </th>
                          <th scope="col" className="px-2 py-2 font-semibold">
                            Routing Label
                          </th>
                          <th
                            scope="col"
                            className="py-2 ps-2 text-end font-semibold"
                          >
                            Attempted Wire
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-token-subtle/70 text-fg-primary">
                        {visibleBecCases.map((item) => (
                          <tr key={item.emailId}>
                            <td className="py-2.5 pe-2 font-sans font-medium whitespace-nowrap">
                              {formatBecSampleId(item.emailId)}
                            </td>
                            <td className="px-2 py-2.5">
                              <div className="font-mono text-xs font-medium text-fg-primary">
                                {item.senderDomain}
                              </div>
                              <div className="text-fg-secondary">
                                {item.subject}
                              </div>
                            </td>
                            <td className="px-2 py-2.5">
                              <Badge variant="neutral" shape="tag" size="sm">
                                {formatCategoryDepartmentLabel(
                                  item.assignedCategory,
                                )}{" "}
                                ·{" "}
                                {formatCategoryDepartmentLabel(
                                  item.assignedPriority,
                                )}
                              </Badge>
                            </td>
                            <td className="py-2.5 ps-2 text-end font-mono font-semibold tabular-nums">
                              {item.attemptedAmountUsd !== null
                                ? formatUsd(item.attemptedAmountUsd)
                                : item.amountStatus}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {governance.bec.cases.length > BEC_DEFAULT_VISIBLE_ROWS ? (
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowAllBec((prev) => !prev)}
                        className="h-7 px-2.5 text-xs text-fg-link hover:text-fg-primary"
                      >
                        {showAllBec
                          ? "Show fewer"
                          : `Show all ${formatInt(governance.bec.cases.length)} attempts`}
                      </Button>
                    </div>
                  ) : null}

                  <DisclosureBanner
                    variant="warning"
                    title="Attempted Wire Amounts Only"
                    description={`${formatInt(governance.bec.singleAmountAttemptCount)} validated single-amount requests totaling ${formatUsd(governance.bec.validatedSingleAmountBecTotalUsd)} — NOT confirmed financial loss and NOT confirmed live system-blocked events.`}
                  />
                </>
              )}
            </div>
          </CardContent>
        </div>
      </Card>

      {/* Right (5 cols): Stage 1 Spam Signals (Full Stage 1 Offline Corpus) */}
      <Card className="flex flex-col justify-between rounded-xl border-border-token-subtle bg-surface-card shadow-ag-sm lg:col-span-5">
        <div>
          <CardHeader className="gap-3 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle as="h3">Spam Indicators &amp; Keywords</CardTitle>
                <CardDescription className="mt-1">
                  {stage1Tab === "signals"
                    ? "Text-pattern prevalence in spam vs. non-spam mail (offline evaluation dataset)."
                    : "Top spam-associated keywords and spam-only terms (0% in non-spam mail)."}
                </CardDescription>
              </div>
              {isFiltered ? (
                <Badge variant="neutral" shape="pill" size="sm">
                  {formatEmailScopeBadgeLabel(stage1.nonFilteredScopeLabel)}
                </Badge>
              ) : null}
            </div>

            <div className="border-t border-border-token-subtle/70 pt-3">
              <div
                role="tablist"
                aria-label="Spam Indicators and Keywords view"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border-token-subtle bg-surface-subtle/80 p-1"
              >
                <button
                  id={signalsTabId}
                  role="tab"
                  type="button"
                  aria-selected={stage1Tab === "signals"}
                  aria-controls={stage1PanelId}
                  onClick={() => setStage1Tab("signals")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    stage1Tab === "signals"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Spam Patterns
                </button>
                <button
                  id={keywordsTabId}
                  role="tab"
                  type="button"
                  aria-selected={stage1Tab === "keywords"}
                  aria-controls={stage1PanelId}
                  onClick={() => setStage1Tab("keywords")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    stage1Tab === "keywords"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Top Keywords
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div
              id={stage1PanelId}
              role="tabpanel"
              aria-labelledby={
                stage1Tab === "signals" ? signalsTabId : keywordsTabId
              }
              className="flex flex-col gap-3"
            >
              {stage1Tab === "signals" ? (
                <>
                  <ul className="flex flex-col gap-2">
                    {stage1.signalLift.map((row) => (
                      <li
                        key={row.signalKey}
                        className="flex flex-col gap-1 rounded-lg border border-border-token-subtle/70 bg-surface-subtle/40 px-3 py-2"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-sans text-xs font-semibold text-fg-primary">
                            {row.label}
                          </span>
                          <span className="font-mono text-xs font-semibold tabular-nums text-fg-primary">
                            {formatLiftRatio(row.liftRatio)}
                          </span>
                        </div>

                        <div
                          aria-hidden="true"
                          className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                        >
                          {row.logScalePct > 0 ? (
                            <div
                              className="h-full rounded-full bg-navy-900"
                              style={{
                                width: `${Math.min(100, Math.max(2, row.logScalePct))}%`,
                              }}
                            />
                          ) : null}
                        </div>

                        <div className="flex items-center justify-between font-sans text-xs text-fg-muted">
                          <span>
                            Spam {formatPct(row.spamPct, 1)} (
                            {formatInt(row.spamCount)})
                          </span>
                          <span>
                            Non-Spam {formatPct(row.hamPct, 2)} (
                            {formatInt(row.hamCount)})
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <DisclosureBanner
                    variant="info"
                    title="Relative Scale"
                    description={`${
                      leadingSignal
                        ? `${leadingSignal.label} (${formatLiftRatio(leadingSignal.liftRatio)})`
                        : "Leading spam indicator"
                    } uses a compressed bar scale so peer indicators remain readable.`}
                  />
                </>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-start font-sans text-xs">
                      <caption className="sr-only">
                        Top lift-ranked spam keywords in offline spam evaluation
                        dataset
                      </caption>
                      <thead>
                        <tr className="border-b border-border-token-subtle text-fg-secondary">
                          <th scope="col" className="py-2 pe-2 font-semibold">
                            Keyword
                          </th>
                          <th
                            scope="col"
                            className="px-2 py-2 text-end font-semibold"
                          >
                            In Spam
                          </th>
                          <th
                            scope="col"
                            className="px-2 py-2 text-end font-semibold"
                          >
                            In Non-Spam
                          </th>
                          <th
                            scope="col"
                            className="py-2 ps-2 text-end font-semibold"
                          >
                            Lift
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-token-subtle/70 text-fg-primary">
                        {visibleKeywords.map((kw) => (
                          <tr key={kw.keyword}>
                            <td className="py-2 pe-2 font-mono font-semibold text-fg-primary">
                              {kw.keyword}
                            </td>
                            <td className="px-2 py-2 text-end font-mono tabular-nums text-fg-secondary">
                              {formatPct(kw.spamDocPct, 1)}
                            </td>
                            <td className="px-2 py-2 text-end font-mono tabular-nums text-fg-muted">
                              {formatPct(kw.hamDocPct, 2)}
                            </td>
                            <td className="py-2 ps-2 text-end font-mono font-semibold tabular-nums">
                              {Number.isFinite(kw.liftRatio)
                                ? `${kw.liftRatio.toFixed(2)}x`
                                : "Undefined"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {allTopKeywords.length > KEYWORDS_DEFAULT_VISIBLE_ROWS ? (
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowAllKeywords((prev) => !prev)}
                        className="h-7 px-2.5 text-xs text-fg-link hover:text-fg-primary"
                      >
                        {showAllKeywords
                          ? "Show fewer"
                          : `Show all ${formatInt(allTopKeywords.length)}`}
                      </Button>
                    </div>
                  ) : null}

                  {stage1.keywords.zeroHamExclusiveIndicators.length > 0 ? (
                    <div className="flex flex-col gap-1.5 rounded-lg border border-border-token-subtle/80 bg-surface-subtle/50 p-3">
                      <span className="font-sans text-xs font-semibold text-fg-primary">
                        Spam-Only Keywords (0% in Non-Spam)
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {stage1.keywords.zeroHamExclusiveIndicators.map(
                          (ind) => (
                            <Badge
                              key={ind.keyword}
                              variant="warning"
                              shape="tag"
                              size="sm"
                            >
                              {ind.keyword} ({formatPct(ind.spamDocPct, 1)})
                            </Badge>
                          ),
                        )}
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </CardContent>
        </div>
      </Card>
    </div>
  );
}
