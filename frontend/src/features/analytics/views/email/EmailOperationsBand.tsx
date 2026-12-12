import { useId, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/Badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import { ChartCard, ResponsiveChartSlot } from "../../components/ChartCard";
import { DisclosureBanner } from "../../components/DisclosureBanner";
import {
  CHART_AXIS_TICK_STYLE,
  CHART_TOKENS,
  createRechartsTooltipRenderer,
} from "../../lib/chartTokens";
import {
  formatCategoryDepartmentLabel,
  formatInt,
  formatPct,
} from "../../lib/formatters";
import { type EmailStage2CubeSliceResult } from "../../selectors/emailSelectors";

export interface EmailOperationsBandProps {
  readonly slice: EmailStage2CubeSliceResult;
}

type OperationsDetailTab = "domains" | "attachments";

const workloadTooltipRenderer = createRechartsTooltipRenderer({
  labelMap: {
    high: "High Priority",
    medium: "Medium Priority",
    low: "Low Priority",
  },
  formatValue: (value) => `${formatInt(value)} emails`,
  footnote: (_label, raw) => {
    const total = raw?.total;
    const highPct = raw?.highPriorityPct;
    if (
      typeof total === "number" &&
      Number.isFinite(total) &&
      typeof highPct === "number" &&
      Number.isFinite(highPct)
    ) {
      return `${formatInt(total)} routed emails · ${formatPct(highPct, 1)} high priority`;
    }
    return "Routing sample queue (undated records).";
  },
});

export function EmailOperationsBand({ slice }: EmailOperationsBandProps) {
  const tabsId = useId();
  const [activeTab, setActiveTab] = useState<OperationsDetailTab>("domains");

  const panelId = `${tabsId}-panel`;
  const domainsTabId = `${tabsId}-tab-domains`;
  const attachmentsTabId = `${tabsId}-tab-attachments`;

  const chartData = slice.byCategory.map((row) => ({
    ...row,
    categoryLabel: formatCategoryDepartmentLabel(row.category),
  }));

  const companionTable = {
    caption: "Routed sample email volume by department and priority",
    columns: [
      { key: "department", header: "Department" },
      { key: "high", header: "High", align: "end" as const },
      { key: "medium", header: "Medium", align: "end" as const },
      { key: "low", header: "Low", align: "end" as const },
      { key: "total", header: "Total", align: "end" as const },
      { key: "highPct", header: "High %", align: "end" as const },
    ],
    rows: slice.byCategory.map((row) => ({
      department: formatCategoryDepartmentLabel(row.category),
      high: formatInt(row.high),
      medium: formatInt(row.medium),
      low: formatInt(row.low),
      total: formatInt(row.total),
      highPct: formatPct(row.highPriorityPct, 1),
    })),
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left (7 cols): Department Workload & Priority Horizontal Stacked BarChart */}
      <ChartCard
        title="Department Workload & Priority"
        description="Routed sample email volume by department and priority (undated sample set)."
        className="lg:col-span-7"
        badge={
          slice.isFiltered ? (
            <Badge variant="gold" shape="pill" size="sm">
              {slice.scope.label}
            </Badge>
          ) : undefined
        }
        legend={
          <div className="flex flex-wrap items-center gap-3 font-sans text-xs text-fg-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-xs bg-navy-900"
              />
              <span>High</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-xs bg-gold-700"
              />
              <span>Medium</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-xs bg-slate-600"
              />
              <span>Low</span>
            </span>
          </div>
        }
        state={slice.isEmptySlice ? "empty" : "ready"}
        emptyMessage="No routed sample emails match the selected department and priority filters."
        height={275}
        summaryText={
          !slice.isEmptySlice
            ? `Routed sample queue showing ${formatInt(slice.totalEmails)} emails across ${formatInt(slice.byCategory.length)} departments (${formatInt(slice.highPriorityCount)} high, ${formatInt(slice.mediumPriorityCount)} medium, ${formatInt(slice.lowPriorityCount)} low priority).`
            : undefined
        }
        companionTable={companionTable}
      >
        <ResponsiveChartSlot height={275}>
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ top: 8, right: 16, left: 4, bottom: 4 }}
            title="Department Workload & Priority"
            aria-label="Department Workload and Priority horizontal stacked bar chart"
          >
            <CartesianGrid
              horizontal={false}
              stroke={CHART_TOKENS.gridline}
              strokeDasharray="3 3"
            />
            <XAxis
              type="number"
              allowDecimals={false}
              axisLine={false}
              tickLine={false}
              tick={CHART_AXIS_TICK_STYLE}
            />
            <YAxis
              type="category"
              dataKey="categoryLabel"
              width={72}
              axisLine={false}
              tickLine={false}
              tick={CHART_AXIS_TICK_STYLE}
            />
            <RechartsTooltip
              cursor={{ fill: CHART_TOKENS.cursorFill }}
              content={workloadTooltipRenderer}
              isAnimationActive={false}
            />
            <Bar
              dataKey="high"
              name="High Priority"
              stackId="priority"
              fill={CHART_TOKENS.series1}
              isAnimationActive={false}
            />
            <Bar
              dataKey="medium"
              name="Medium Priority"
              stackId="priority"
              fill={CHART_TOKENS.series3}
              isAnimationActive={false}
            />
            <Bar
              dataKey="low"
              name="Low Priority"
              stackId="priority"
              fill={CHART_TOKENS.series2}
              radius={[0, 4, 4, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveChartSlot>
      </ChartCard>

      {/* Right (5 cols): Sender Domains & Attachments by Dept */}
      <Card className="flex flex-col justify-between rounded-xl border-border-token-subtle bg-surface-card shadow-ag-sm lg:col-span-5">
        <div>
          <CardHeader className="gap-3 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle as="h3">Domain &amp; Attachment Signals</CardTitle>
                <CardDescription className="mt-1">
                  {activeTab === "domains"
                    ? "Sender domain breakdown for the selected emails."
                    : "Attachment rate by department for the selected emails."}
                </CardDescription>
              </div>
              {slice.isFiltered ? (
                <Badge variant="gold" shape="pill" size="sm">
                  {slice.scope.label}
                </Badge>
              ) : null}
            </div>

            <div className="border-t border-border-token-subtle/70 pt-3">
              <div
                role="tablist"
                aria-label="Domain and Attachment Signals view"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border-token-subtle bg-surface-subtle/80 p-1"
              >
                <button
                  id={domainsTabId}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === "domains"}
                  aria-controls={panelId}
                  onClick={() => setActiveTab("domains")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    activeTab === "domains"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Sender Domains
                </button>
                <button
                  id={attachmentsTabId}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === "attachments"}
                  aria-controls={panelId}
                  onClick={() => setActiveTab("attachments")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    activeTab === "attachments"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Attachments by Department
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div
              id={panelId}
              role="tabpanel"
              aria-labelledby={
                activeTab === "domains" ? domainsTabId : attachmentsTabId
              }
              className="flex flex-col gap-3"
            >
              {activeTab === "domains" ? (
                <>
                  {slice.isEmptySlice ? (
                    <div className="rounded-lg border border-border-token-subtle bg-surface-subtle px-4 py-8 text-center font-sans text-xs text-fg-secondary">
                      No sender domain records match the selected department and
                      priority filters.
                    </div>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {slice.senderDomains.map((dom) => {
                        const share = dom.shareOfSlicePct ?? 0;
                        const isBec = dom.domainClass === "Spoofed/BEC";
                        const isOtherSpam = dom.domainClass.includes("Spam");
                        return (
                          <li
                            key={dom.domainClass}
                            className="flex flex-col gap-1 rounded-lg border border-border-token-subtle/70 bg-surface-subtle/40 px-3 py-2"
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-sans text-xs font-semibold text-fg-primary">
                                {dom.domainClass}
                              </span>
                              <span className="font-mono text-xs font-semibold tabular-nums text-fg-primary">
                                {formatInt(dom.count)}{" "}
                                <span className="font-sans font-normal text-fg-secondary">
                                  ({formatPct(share, 1)})
                                </span>
                              </span>
                            </div>

                            <div
                              aria-hidden="true"
                              className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                            >
                              {share > 0 ? (
                                <div
                                  className={cn(
                                    "h-full rounded-full",
                                    isBec
                                      ? "bg-status-warning-base"
                                      : isOtherSpam
                                        ? "bg-gold-700"
                                        : "bg-navy-900",
                                  )}
                                  style={{
                                    width: `${Math.min(100, Math.max(2, share))}%`,
                                  }}
                                />
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <DisclosureBanner
                    variant="info"
                    title="Rule-Based Domain Matching"
                    description="Matched using known internal and spoofed-domain lists (not live SPF/DKIM/DMARC checks)."
                  />
                </>
              ) : (
                <>
                  {slice.isEmptySlice ? (
                    <div className="rounded-lg border border-border-token-subtle bg-surface-subtle px-4 py-8 text-center font-sans text-xs text-fg-secondary">
                      No department attachment records match the selected
                      department and priority filters.
                    </div>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {slice.byCategory.map((row) => (
                        <li
                          key={row.category}
                          className="flex flex-col gap-1 rounded-lg border border-border-token-subtle/70 bg-surface-subtle/40 px-3 py-2"
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-sans text-xs font-semibold text-fg-primary">
                              {formatCategoryDepartmentLabel(row.category)}
                            </span>
                            <span className="font-mono text-xs font-semibold tabular-nums text-fg-primary">
                              {formatPct(row.attachmentPct, 1)}{" "}
                              <span className="font-sans font-normal text-fg-secondary">
                                ({formatInt(row.attachments)}/
                                {formatInt(row.total)})
                              </span>
                            </span>
                          </div>

                          <div
                            aria-hidden="true"
                            className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                          >
                            {row.attachmentPct > 0 ? (
                              <div
                                className="h-full rounded-full bg-navy-900"
                                style={{
                                  width: `${Math.min(100, Math.max(2, row.attachmentPct))}%`,
                                }}
                              />
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <DisclosureBanner
                    variant="info"
                    title="Attachment Indicator Only"
                    description="Shows whether an attachment was flagged on the email; does not indicate file type, page count, or processing workload."
                  />
                </>
              )}
            </div>
          </CardContent>
        </div>
      </Card>
    </div>
  );
}
