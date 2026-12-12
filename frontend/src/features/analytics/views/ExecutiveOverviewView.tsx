import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookOpenCheck,
  Landmark,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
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
import { ChartCard, ResponsiveChartSlot } from "../components/ChartCard";
import { DepartmentErrorState } from "../components/DepartmentErrorState";
import { KpiStatCard } from "../components/KpiStatCard";
import {
  CHART_AXIS_TICK_STYLE,
  CHART_TOKENS,
  createRechartsTooltipRenderer,
} from "../lib/chartTokens";
import {
  formatAdaptivePct,
  formatCompactUsd,
  formatDepartmentLabel,
  formatInt,
  formatPct,
  formatSignedPct,
  formatUsd,
} from "../lib/formatters";
import { type DepartmentKey } from "../schemas/common.schema";
import {
  selectEmlV01Benchmark,
  selectExecutiveEmailKpi,
  selectExecutiveFinanceKpi,
  selectExecutiveGovernanceKpi,
  selectExecutiveHiddenAnomalies,
  selectExecutiveHrKpi,
  selectHistoricalSpendTrajectory,
  selectKbCoverageGap,
} from "../selectors/executiveSelectors";
import { type AnalyticsBundle } from "../services/analyticsLoader";

export interface ExecutiveOverviewViewProps {
  readonly status: "loading" | "ready";
  readonly bundle: AnalyticsBundle | null;
  readonly onRetry: () => void;
  readonly onOpenAiDrawer: (department: "all" | DepartmentKey) => void;
  readonly onSelectDepartmentTab: (department: DepartmentKey) => void;
  readonly visibleDepartments?: readonly DepartmentKey[];
}

const DEFAULT_VISIBLE_DEPARTMENTS: readonly DepartmentKey[] = [
  "finance",
  "email",
  "hr",
];

const spendTrajectoryTooltip = createRechartsTooltipRenderer({
  labelMap: {
    spendUsd: "Monthly Spend",
  },
  formatValue: (value) => formatUsd(value),
  footnote: (_label, raw) => {
    const inv = raw?.invoices;
    if (typeof inv === "number" && Number.isFinite(inv)) {
      return `${formatInt(inv)} invoices · Historical record`;
    }
    return "Historical invoice record.";
  },
});

export function ExecutiveOverviewView({
  status,
  bundle,
  onRetry,
  onOpenAiDrawer,
  onSelectDepartmentTab,
  visibleDepartments = DEFAULT_VISIBLE_DEPARTMENTS,
}: ExecutiveOverviewViewProps) {
  if (status === "loading" || !bundle) {
    return (
      <div
        className="flex flex-col gap-5"
        aria-label="Loading Executive Overview"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiStatCard state="loading" label="Invoice Spend" />
          <KpiStatCard state="loading" label="Email Security" />
          <KpiStatCard state="loading" label="Candidate CV Pool" />
          <KpiStatCard state="loading" label="Policy Coverage" />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <ChartCard
            title="Monthly Spend Trend"
            state="loading"
            height={230}
            className="lg:col-span-7"
          />
          <ChartCard
            title="Key Risks & Alerts"
            state="loading"
            height={230}
            className="lg:col-span-5"
          />
        </div>
      </div>
    );
  }

  const allFailed =
    bundle.finance.status === "error" &&
    bundle.email.status === "error" &&
    bundle.hr.status === "error";

  if (allFailed) {
    return (
      <DepartmentErrorState
        title="Executive Overview Unavailable"
        message="Finance, Email, and HR analytics data could not be loaded or verified. Please retry."
        onRetry={onRetry}
      />
    );
  }

  const finKpi = selectExecutiveFinanceKpi(bundle.finance);
  const emailKpi = selectExecutiveEmailKpi(bundle.email);
  const hrKpi = selectExecutiveHrKpi(bundle.hr);
  const govKpi = selectExecutiveGovernanceKpi(bundle);
  const kbGap = selectKbCoverageGap(bundle.email);
  const emlV01 = selectEmlV01Benchmark(bundle.finance, bundle.email);
  const trajectory = selectHistoricalSpendTrajectory(bundle.finance);
  const anomalies = selectExecutiveHiddenAnomalies(bundle);

  const legalAndSupportDocsCount =
    kbGap.status === "ready"
      ? kbGap.departmentRows
          .filter(
            (r) => r.department === "legal" || r.department === "support",
          )
          .reduce(
            (acc, r) =>
              acc === null || r.l1ToL2PublishedDocsCount === null
                ? null
                : acc + r.l1ToL2PublishedDocsCount,
            0 as number | null,
          )
      : null;

  const spendExtremes = (() => {
    if (trajectory.status !== "ready" || trajectory.months.length === 0) {
      return null;
    }
    let highest = trajectory.months[0]!;
    let lowest = trajectory.months[0]!;
    for (const point of trajectory.months) {
      if (point.spendUsd > highest.spendUsd) highest = point;
      if (point.spendUsd < lowest.spendUsd) lowest = point;
    }
    return { highest, lowest };
  })();

  const activeRiskCount = [
    anomalies.unverifiedEmailAndSpoofing.status === "ready",
    anomalies.pricingOutliers.status === "ready",
    anomalies.identityAndSkillSkew.status === "ready",
  ].filter(Boolean).length;

  const canOpenFinance = visibleDepartments.includes("finance");
  const canOpenEmail = visibleDepartments.includes("email");
  const canOpenHr = visibleDepartments.includes("hr");

  const incompleteExternalCvsCount =
    bundle.hr.status === "ready"
      ? bundle.hr.data.resumeCorpus.layoutFamilies
          .filter((family) => family.layoutFamily === "real_kaggle")
          .reduce(
            (sum, family) =>
              sum + Math.max(0, family.cvCount - family.completeRubricCount),
            0,
          )
      : null;

  const guardrailsFooterSummary = (() => {
    const withheldPart =
      govKpi.aboveCeilingWithheldCount !== null
        ? `${formatInt(govKpi.aboveCeilingWithheldCount)} restricted policies withheld`
        : "restricted policy count unavailable";
    const rejectedPart =
      govKpi.totalSchemaRejectedRecords !== null
        ? `${formatInt(govKpi.totalSchemaRejectedRecords)} validation errors`
        : "cross-module validation error count unavailable";
    return `Data governance & access rules (${withheldPart} · ${rejectedPart})`;
  })();

  return (
    <div className="flex flex-col gap-5">
      {/* Row 1: 4 Executive KPI Cards with Subtle Semantic Accents & Department Drill-Down */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1 — Invoice Spend */}
        {finKpi.status === "error" ? (
          <KpiStatCard
            state="error"
            label="Invoice Spend"
            message={finKpi.message}
            onRetry={onRetry}
          />
        ) : (
          <KpiStatCard
            state="ready"
            label="Invoice Spend"
            accentTone="navy"
            icon={
              <Landmark
                strokeWidth={ICON_STROKE_WIDTH.default}
                className="h-4 w-4 text-navy-900"
              />
            }
            primaryValue={formatCompactUsd(finKpi.totalInvoiceSpendUsd)}
            primaryMeta={`${formatInt(finKpi.totalInvoices)} invoices · ${
              finKpi.avgCompleteMonthSpendUsd !== null
                ? `Avg ${formatCompactUsd(finKpi.avgCompleteMonthSpendUsd)}/mo`
                : "Avg unavailable"
            }`}
            badge={{
              text:
                finKpi.ytdVsSplyPct !== null
                  ? `${formatSignedPct(finKpi.ytdVsSplyPct)} YTD`
                  : "YTD Unavailable",
              variant: "neutral",
            }}
            sourceNote={`Exact executed ledger spend: ${formatUsd(finKpi.totalInvoiceSpendUsd)} across ${formatInt(finKpi.totalInvoices)} deduplicated invoices (${finKpi.ytdYear} vs ${finKpi.splyYear} calendar window; source coverage unverified). Strictly separated from email signals.`}
            actionLabel={canOpenFinance ? "Open Finance workspace" : undefined}
            onAction={
              canOpenFinance
                ? () => onSelectDepartmentTab("finance")
                : undefined
            }
          />
        )}

        {/* Card 2 — Email Security */}
        {emailKpi.status === "error" ? (
          <KpiStatCard
            state="error"
            label="Email Security"
            message={emailKpi.message}
            onRetry={onRetry}
          />
        ) : (
          <KpiStatCard
            state="ready"
            label="Email Security"
            accentTone="warning"
            icon={
              <ShieldAlert
                strokeWidth={ICON_STROKE_WIDTH.default}
                className="h-4 w-4 text-status-warning-base"
              />
            }
            primaryValue={`${formatInt(emailKpi.becAttemptCount)} Fraud Alerts`}
            primaryMeta={`${formatCompactUsd(emailKpi.becAttemptedUsd)} requested in emails`}
            badge={{
              text: "Attempted · Not Loss",
              variant: "warning",
              dot: true,
            }}
            sourceNote={`${emailKpi.sourceNote} Exact validated single-amount BEC requests: ${formatUsd(emailKpi.becAttemptedUsd)} (NOT confirmed financial loss or live blocked traffic). ${
              emlV01.status === "ready"
                ? `Scale benchmark: ${emlV01.formula} (${emlV01.interpretation})`
                : emlV01.reason
            }`}
            actionLabel={canOpenEmail ? "Open Email workspace" : undefined}
            onAction={
              canOpenEmail ? () => onSelectDepartmentTab("email") : undefined
            }
          />
        )}

        {/* Card 3 — Candidate CV Pool */}
        {hrKpi.status === "error" ? (
          <KpiStatCard
            state="error"
            label="Candidate CV Pool"
            message={hrKpi.message}
            onRetry={onRetry}
          />
        ) : (
          <KpiStatCard
            state="ready"
            label="Candidate CV Pool"
            accentTone="info"
            icon={
              <Users
                strokeWidth={ICON_STROKE_WIDTH.default}
                className="h-4 w-4 text-status-info-base"
              />
            }
            primaryValue={formatPct(hrKpi.completeRubricPct, 1)}
            primaryMeta={`${formatInt(hrKpi.totalCvs)} CVs · Field completeness`}
            badge={{
              text: `${formatInt(hrKpi.duplicateEmailCount)} Duplicate Emails`,
              variant: "info",
            }}
            sourceNote={`${hrKpi.sourceNote} Weighted screening field readiness: ${formatPct(hrKpi.weightedFieldReadinessPct)}; company field completeness: ${formatPct(hrKpi.companyCompletenessPct)}. Aggregate privacy check flagged ${formatInt(hrKpi.duplicateEmailCount)} duplicate email rows.`}
            actionLabel={canOpenHr ? "Open HR workspace" : undefined}
            onAction={canOpenHr ? () => onSelectDepartmentTab("hr") : undefined}
          />
        )}

        {/* Card 4 — Policy Coverage */}
        {kbGap.status === "error" ? (
          <KpiStatCard
            state="error"
            label="Policy Coverage"
            message={kbGap.message}
            onRetry={onRetry}
          />
        ) : (
          <KpiStatCard
            state="ready"
            label="Policy Coverage"
            accentTone="gold"
            icon={
              <BookOpenCheck
                strokeWidth={ICON_STROKE_WIDTH.default}
                className="h-4 w-4 text-gold-700"
              />
            }
            primaryValue={`${formatAdaptivePct(kbGap.legalPlusSupportHighPrioritySharePct)} Gap`}
            primaryMeta={`${formatInt(kbGap.legalPlusSupportHighPriorityCount)} of ${formatInt(kbGap.stage2TotalHighPriorityCount)} urgent emails uncovered`}
            badge={{
              text:
                legalAndSupportDocsCount !== null
                  ? `Legal & Support: ${formatInt(legalAndSupportDocsCount)} Docs`
                  : "Legal & Support: Unavailable",
              variant: "warning",
              dot: true,
            }}
            sourceNote={kbGap.scopeNote}
            actionLabel={canOpenEmail ? "Open Email workspace" : undefined}
            onAction={
              canOpenEmail ? () => onSelectDepartmentTab("email") : undefined
            }
          />
        )}
      </div>

      {/* Row 2: 2-Card Diagnostic Band (7/5 Split) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left (lg:col-span-7): Monthly Spend Trend AreaChart */}
        <ChartCard
          title="Monthly Spend Trend"
          description={
            trajectory.status === "ready"
              ? `Invoice spend across ${formatInt(trajectory.monthCount)} complete months (${trajectory.windowLabel}).`
              : "Monthly invoice spend trend."
          }
          className="lg:col-span-7"
          legend={
            trajectory.status === "ready" &&
            trajectory.avgMonthlySpendUsd !== null ? (
              <span className="inline-flex items-center gap-2 font-sans text-xs font-medium text-fg-secondary">
                <span
                  aria-hidden="true"
                  className="inline-block w-4 border-t-2 border-dashed border-gold-700"
                />
                <span>
                  Avg {formatCompactUsd(trajectory.avgMonthlySpendUsd)}/mo
                </span>
              </span>
            ) : null
          }
          state={
            trajectory.status === "error"
              ? "error"
              : trajectory.months.length === 0
                ? "empty"
                : "ready"
          }
          errorMessage={
            trajectory.status === "error" ? trajectory.message : undefined
          }
          onRetry={onRetry}
          height={230}
          summaryText={
            trajectory.status === "ready"
              ? `Invoice spend across ${trajectory.monthCount} complete months (${trajectory.windowLabel}), averaging ${
                  trajectory.avgMonthlySpendUsd !== null
                    ? formatUsd(trajectory.avgMonthlySpendUsd)
                    : "unavailable"
                } per complete month.`
              : undefined
          }
          companionTable={
            trajectory.status === "ready"
              ? {
                  caption:
                    "Monthly invoice spend across complete calendar months",
                  columns: [
                    { key: "month", header: "Month" },
                    {
                      key: "spend",
                      header: "Monthly Spend",
                      align: "end",
                    },
                    {
                      key: "invoices",
                      header: "Invoices",
                      align: "end",
                    },
                  ],
                  rows: trajectory.months.map((m) => ({
                    month: m.label,
                    spend: formatUsd(m.spendUsd),
                    invoices: formatInt(m.invoices),
                  })),
                }
              : undefined
          }
        >
          <div className="flex flex-col gap-3.5">
            {trajectory.status === "ready" ? (
              <ResponsiveChartSlot height={230}>
                <AreaChart
                  data={[...trajectory.months]}
                  margin={{ top: 14, right: 16, left: 0, bottom: 4 }}
                  title="Monthly Spend Trend"
                  aria-label="Monthly Spend Trend 22-month invoice spend area chart"
                >
                  <defs>
                    <linearGradient
                      id="ag-spend-trajectory-gradient"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="5%"
                        stopColor={CHART_TOKENS.series1}
                        stopOpacity={0.22}
                      />
                      <stop
                        offset="95%"
                        stopColor={CHART_TOKENS.series3}
                        stopOpacity={0.03}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    vertical={false}
                    stroke={CHART_TOKENS.gridline}
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    interval="preserveStartEnd"
                    minTickGap={28}
                    tick={CHART_AXIS_TICK_STYLE}
                  />
                  <YAxis
                    domain={[0, "auto"]}
                    tickFormatter={(v: number) => formatCompactUsd(v)}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                    tick={CHART_AXIS_TICK_STYLE}
                  />
                  <RechartsTooltip
                    cursor={{
                      stroke: CHART_TOKENS.series2,
                      strokeDasharray: "3 3",
                    }}
                    content={spendTrajectoryTooltip}
                    isAnimationActive={false}
                  />
                  {trajectory.avgMonthlySpendUsd !== null ? (
                    <ReferenceLine
                      y={trajectory.avgMonthlySpendUsd}
                      stroke={CHART_TOKENS.series3}
                      strokeDasharray="5 4"
                      strokeWidth={1.5}
                    />
                  ) : null}
                  <Area
                    type="linear"
                    dataKey="spendUsd"
                    name="Monthly Spend"
                    stroke={CHART_TOKENS.series1}
                    strokeWidth={2}
                    fill="url(#ag-spend-trajectory-gradient)"
                    activeDot={{
                      r: 4,
                      fill: CHART_TOKENS.series1,
                      stroke: CHART_TOKENS.surfaceCard,
                      strokeWidth: 2,
                    }}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveChartSlot>
            ) : null}

            {spendExtremes ? (
              <dl className="grid grid-cols-1 gap-2 rounded-lg border border-border-token-subtle/70 bg-surface-subtle/50 px-3.5 py-2.5 sm:grid-cols-3 sm:gap-4">
                <div className="flex flex-col gap-0.5">
                  <dt className="inline-flex items-center gap-1.5 font-sans text-xs text-fg-muted">
                    <ArrowUpRight
                      aria-hidden="true"
                      strokeWidth={ICON_STROKE_WIDTH.default}
                      className="h-3.5 w-3.5 shrink-0 text-navy-900"
                    />
                    <span>Highest Month</span>
                  </dt>
                  <dd className="font-sans text-xs font-semibold tabular-nums text-fg-primary">
                    {formatCompactUsd(spendExtremes.highest.spendUsd)} (
                    {spendExtremes.highest.label})
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="inline-flex items-center gap-1.5 font-sans text-xs text-fg-muted">
                    <ArrowDownRight
                      aria-hidden="true"
                      strokeWidth={ICON_STROKE_WIDTH.default}
                      className="h-3.5 w-3.5 shrink-0 text-fg-secondary"
                    />
                    <span>Lowest Month</span>
                  </dt>
                  <dd className="font-sans text-xs font-semibold tabular-nums text-fg-primary">
                    {formatCompactUsd(spendExtremes.lowest.spendUsd)} (
                    {spendExtremes.lowest.label})
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="inline-flex items-center gap-1.5 font-sans text-xs text-fg-muted">
                    <Activity
                      aria-hidden="true"
                      strokeWidth={ICON_STROKE_WIDTH.default}
                      className="h-3.5 w-3.5 shrink-0 text-gold-700"
                    />
                    <span>Avg. Monthly Spend</span>
                  </dt>
                  <dd className="font-sans text-xs font-semibold tabular-nums text-fg-primary">
                    {trajectory.status === "ready" &&
                    trajectory.avgMonthlySpendUsd !== null
                      ? formatCompactUsd(trajectory.avgMonthlySpendUsd)
                      : "Unavailable"}
                  </dd>
                </div>
              </dl>
            ) : null}

            {visibleDepartments.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-token-subtle/70 pt-3">
                <span className="font-sans text-xs text-fg-muted">
                  Department Workspaces
                </span>

                <div className="flex flex-wrap items-center gap-1.5">
                  {visibleDepartments.map((dept) => (
                    <Button
                      key={dept}
                      variant="ghost"
                      size="sm"
                      onClick={() => onSelectDepartmentTab(dept)}
                      className="h-7 px-2.5 text-xs text-fg-secondary hover:text-fg-primary"
                    >
                      {formatDepartmentLabel(dept)}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </ChartCard>

        {/* Right (lg:col-span-5): Key Risks & Alerts (Priority Ordered) */}
        <Card className="flex flex-col justify-between rounded-xl border-border-token-subtle bg-surface-card shadow-ag-sm lg:col-span-5">
          <div>
            <CardHeader className="gap-1.5 pb-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Sparkles
                    aria-hidden="true"
                    strokeWidth={ICON_STROKE_WIDTH.default}
                    className="h-4 w-4 shrink-0 text-gold-700"
                  />
                  <CardTitle as="h3">Key Risks &amp; Alerts</CardTitle>
                </div>
                <Badge
                  variant={activeRiskCount > 0 ? "warning" : "neutral"}
                  shape="pill"
                  size="sm"
                >
                  {formatInt(activeRiskCount)} Active
                </Badge>
              </div>
              <CardDescription>
                Issues requiring review across Finance, Email, and HR.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-3">
              {/* 1. Suspicious Emails & Spoofing (High Priority — Email) */}
              <div className="flex items-start justify-between gap-3 rounded-lg border border-border-token-subtle/80 border-s-[3px] border-s-status-error-base bg-surface-subtle/55 p-3.5">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <ShieldAlert
                    aria-hidden="true"
                    strokeWidth={ICON_STROKE_WIDTH.default}
                    className="mt-0.5 h-4 w-4 shrink-0 text-status-error-base"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                      <h4 className="font-sans text-xs font-semibold text-fg-primary">
                        Suspicious Emails &amp; Spoofing
                      </h4>
                      <Badge
                        variant="error"
                        shape="pill"
                        size="sm"
                        className="shrink-0 whitespace-nowrap"
                      >
                        High Priority
                      </Badge>
                    </div>
                    {anomalies.unverifiedEmailAndSpoofing.status === "ready" ? (
                      <p className="mt-1 font-sans text-xs leading-relaxed text-fg-secondary">
                        {emailKpi.status === "ready"
                          ? `${formatCompactUsd(emailKpi.becAttemptedUsd)} in ${formatInt(emailKpi.becAttemptCount)} spoofed wire requests (not in invoices)`
                          : anomalies.unverifiedEmailAndSpoofing
                                .reportedEmailAmountUsd !== null
                            ? `${formatCompactUsd(anomalies.unverifiedEmailAndSpoofing.reportedEmailAmountUsd)} mentioned in finance emails (not in invoices)`
                            : "Spoofed wire details unavailable"}
                        {" · "}
                        {anomalies.unverifiedEmailAndSpoofing.spoofedDomain
                          ? `Fake domain: ${anomalies.unverifiedEmailAndSpoofing.spoofedDomain}`
                          : "Fake domain unavailable"}
                      </p>
                    ) : (
                      <p className="mt-1 font-sans text-xs text-status-error-fg">
                        {anomalies.unverifiedEmailAndSpoofing.message}
                      </p>
                    )}
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  disabled={
                    anomalies.unverifiedEmailAndSpoofing.status !== "ready"
                  }
                  onClick={() => onOpenAiDrawer("email")}
                  className="h-7 w-28 shrink-0 justify-center px-2.5 text-xs"
                  rightIcon={
                    <ArrowRight
                      strokeWidth={ICON_STROKE_WIDTH.default}
                      className="h-3 w-3 rtl:rotate-180"
                    />
                  }
                >
                  Audit
                </Button>
              </div>

              {/* 2. Invoice Price Variances (Medium — Finance) */}
              <div className="flex items-start justify-between gap-3 rounded-lg border border-border-token-subtle/80 border-s-[3px] border-s-status-warning-base bg-surface-subtle/55 p-3.5">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <TrendingUp
                    aria-hidden="true"
                    strokeWidth={ICON_STROKE_WIDTH.default}
                    className="mt-0.5 h-4 w-4 shrink-0 text-status-warning-base"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                      <h4 className="font-sans text-xs font-semibold text-fg-primary">
                        Invoice Price Variances
                      </h4>
                      <Badge
                        variant="warning"
                        shape="pill"
                        size="sm"
                        className="shrink-0 whitespace-nowrap"
                      >
                        Medium
                      </Badge>
                    </div>
                    {anomalies.pricingOutliers.status === "ready" ? (
                      <p className="mt-1 font-sans text-xs leading-relaxed text-fg-secondary">
                        {formatInt(
                          anomalies.pricingOutliers.withinProductOutlierCount,
                        )}{" "}
                        cross-vendor price outliers for review · Top spend
                        vendor: {anomalies.pricingOutliers.topVendorName} (
                        {formatCompactUsd(
                          anomalies.pricingOutliers.topVendorSpendUsd,
                        )}
                        )
                      </p>
                    ) : (
                      <p className="mt-1 font-sans text-xs text-status-error-fg">
                        {anomalies.pricingOutliers.message}
                      </p>
                    )}
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  disabled={anomalies.pricingOutliers.status !== "ready"}
                  onClick={() => onOpenAiDrawer("finance")}
                  className="h-7 w-28 shrink-0 justify-center px-2.5 text-xs"
                  rightIcon={
                    <ArrowRight
                      strokeWidth={ICON_STROKE_WIDTH.default}
                      className="h-3 w-3 rtl:rotate-180"
                    />
                  }
                >
                  Investigate
                </Button>
              </div>

              {/* 3. Duplicate Profiles & Incomplete CVs (Info — HR) */}
              <div className="flex items-start justify-between gap-3 rounded-lg border border-border-token-subtle/80 border-s-[3px] border-s-status-info-base bg-surface-subtle/55 p-3.5">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <Users
                    aria-hidden="true"
                    strokeWidth={ICON_STROKE_WIDTH.default}
                    className="mt-0.5 h-4 w-4 shrink-0 text-status-info-base"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                      <h4 className="font-sans text-xs font-semibold text-fg-primary">
                        Duplicate Profiles &amp; Incomplete CVs
                      </h4>
                      <Badge
                        variant="info"
                        shape="pill"
                        size="sm"
                        className="shrink-0 whitespace-nowrap"
                      >
                        Info
                      </Badge>
                    </div>
                    {anomalies.identityAndSkillSkew.status === "ready" ? (
                      <p className="mt-1 font-sans text-xs leading-relaxed text-fg-secondary">
                        {formatInt(
                          anomalies.identityAndSkillSkew.duplicateNameCount,
                        )}{" "}
                        duplicate names ·{" "}
                        {incompleteExternalCvsCount !== null
                          ? `${formatInt(incompleteExternalCvsCount)} external CVs missing required fields`
                          : "incomplete CV count unavailable"}
                      </p>
                    ) : (
                      <p className="mt-1 font-sans text-xs text-status-error-fg">
                        {anomalies.identityAndSkillSkew.message}
                      </p>
                    )}
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  disabled={anomalies.identityAndSkillSkew.status !== "ready"}
                  onClick={() => onOpenAiDrawer("hr")}
                  className="h-7 w-28 shrink-0 justify-center px-2.5 text-xs"
                  rightIcon={
                    <ArrowRight
                      strokeWidth={ICON_STROKE_WIDTH.default}
                      className="h-3 w-3 rtl:rotate-180"
                    />
                  }
                >
                  Review
                </Button>
              </div>
            </CardContent>
          </div>

          <div className="border-t border-border-token-subtle/70 px-6 py-3.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onOpenAiDrawer("all")}
              className="-mx-2 h-auto min-h-8 w-[calc(100%+1rem)] justify-between py-1.5 px-2 text-start text-xs font-medium whitespace-normal text-fg-link hover:text-fg-primary"
              rightIcon={
                <ArrowRight
                  strokeWidth={ICON_STROKE_WIDTH.default}
                  className="h-3.5 w-3.5 shrink-0 rtl:rotate-180"
                />
              }
            >
              {guardrailsFooterSummary}
            </Button>
          </div>
        </Card>
      </div>

      {/* Row 3: Analytic AI Visual Banner */}
      <Card className="relative overflow-hidden rounded-xl border-border-token-gold/40 bg-surface-card p-0 shadow-ag-sm">
        <div className="relative flex flex-col md:flex-row md:items-stretch">
          {/* Neural Sphere Image (Zero WebGL, Seamless Fade into Card Surface) */}
          <div
            aria-hidden="true"
            className="relative hidden w-56 shrink-0 overflow-hidden md:block lg:w-64"
          >
            <img
              src="/assets/neural-sphere-fade.jpg"
              alt=""
              className="absolute inset-0 h-full w-full object-cover object-left"
              style={{
                maskImage:
                  "linear-gradient(to right, black 62%, transparent 100%)",
                WebkitMaskImage:
                  "linear-gradient(to right, black 62%, transparent 100%)",
              }}
            />
          </div>

          {/* Content (Title + Description stacked cleanly over Quick-Action Chips) + Right CTA */}
          <div className="relative z-10 flex flex-1 flex-col justify-between gap-4 p-5 lg:flex-row lg:items-center">
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-subtle text-gold-700"
                >
                  <Sparkles
                    strokeWidth={ICON_STROKE_WIDTH.default}
                    className="h-4 w-4"
                  />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-semibold text-fg-primary">
                    Analytic AI
                  </h3>
                  <p className="mt-0.5 font-sans text-xs leading-relaxed text-fg-secondary">
                    Ask questions about these numbers, simulate vendor discounts, and check data sources.
                  </p>
                </div>
              </div>

              <div
                role="group"
                aria-label="Analytic AI quick actions"
                className="flex flex-wrap items-center gap-2 sm:ps-12"
              >
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenAiDrawer("finance")}
                  className="h-7 rounded-full bg-surface-subtle/70 px-3 text-xs"
                >
                  Simulate Vendor Discount
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenAiDrawer("email")}
                  className="h-7 rounded-full bg-surface-subtle/70 px-3 text-xs"
                >
                  Compare Fraud vs. Spend
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenAiDrawer("hr")}
                  className="h-7 rounded-full bg-surface-subtle/70 px-3 text-xs"
                >
                  Explore Top HR Skills
                </Button>
              </div>
            </div>

            <Button
              variant="primary"
              size="md"
              onClick={() => onOpenAiDrawer("all")}
              className="shrink-0 self-start rounded-full px-5 lg:self-center"
              rightIcon={
                <ArrowRight
                  strokeWidth={ICON_STROKE_WIDTH.default}
                  className="h-4 w-4 rtl:rotate-180"
                />
              }
            >
              Launch Analytic AI
            </Button>
          </div>
        </div>
      </Card>

      
    </div>
  );
}
