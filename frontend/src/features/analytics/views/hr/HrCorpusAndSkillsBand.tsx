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
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import { ChartCard, ResponsiveChartSlot } from "../../components/ChartCard";
import {
  CHART_AXIS_TICK_STYLE,
  CHART_TOKENS,
  createRechartsTooltipRenderer,
} from "../../lib/chartTokens";
import {
  formatAdaptivePct,
  formatInt,
  formatPct,
} from "../../lib/formatters";
import {
  type HrCubeSliceResult,
  type HrSkillsAndRubricResult,
} from "../../selectors/hrSelectors";

export interface HrCorpusAndSkillsBandProps {
  readonly slice: HrCubeSliceResult;
  readonly skillsAndRubric: HrSkillsAndRubricResult;
  readonly isFiltered: boolean;
  readonly activeScopeLabel: string;
  readonly formatLayoutLabel: (
    layoutFamily: string,
    fallbackLabel: string,
  ) => string;
}

type SkillsAndScreeningTab = "skills" | "fields";

const SKILLS_DEFAULT_VISIBLE_ROWS = 5;

const HR_SCOPE_BADGE_MAP: Readonly<Record<string, string>> = {
  "Not filtered · Resume Corpus": "Not filtered · CV Pool",
  "Not filtered · Dev Emails": "Not filtered · Sample Queue",
};

const SCREENING_FIELD_LABEL_MAP: Readonly<Record<string, string>> = {
  experienceNonEmptyDescriptionsPresent: "Impact Descriptions Present",
};

function formatHrScopeBadgeLabel(rawLabel: string): string {
  return HR_SCOPE_BADGE_MAP[rawLabel] ?? rawLabel;
}

function formatScreeningFieldLabel(key: string, fallbackLabel: string): string {
  return SCREENING_FIELD_LABEL_MAP[key] ?? fallbackLabel;
}

const formatReadinessTooltipRenderer = createRechartsTooltipRenderer({
  labelMap: {
    completeRubricCount: "All Required Fields Present",
    incompleteRubricCount: "Missing Required Fields",
  },
  formatValue: (value) => `${formatInt(value)} CVs`,
  footnote: (_label, raw) => {
    const cvCount = raw?.cvCount;
    const completePct = raw?.completeRubricPct;
    const weightedPct = raw?.weightedFieldReadinessPct;
    if (
      typeof cvCount === "number" &&
      Number.isFinite(cvCount) &&
      typeof completePct === "number" &&
      Number.isFinite(completePct)
    ) {
      const weightedSuffix =
        typeof weightedPct === "number" && Number.isFinite(weightedPct)
          ? ` · ${formatAdaptivePct(weightedPct, 1)} weighted field presence`
          : "";
      return `${formatInt(cvCount)} CVs · ${formatAdaptivePct(completePct, 1)} complete${weightedSuffix}`;
    }
    return "Candidate CV benchmark pool (field check only).";
  },
});

export function HrCorpusAndSkillsBand({
  slice,
  skillsAndRubric,
  isFiltered,
  activeScopeLabel,
  formatLayoutLabel,
}: HrCorpusAndSkillsBandProps) {
  const tabsId = useId();
  const [activeTab, setActiveTab] = useState<SkillsAndScreeningTab>("skills");
  const [showAllSkills, setShowAllSkills] = useState(false);

  const panelId = `${tabsId}-panel`;
  const skillsTabId = `${tabsId}-tab-skills`;
  const fieldsTabId = `${tabsId}-tab-fields`;

  const gap = skillsAndRubric.rubric.syntheticVsRealGap;
  const realKaggleGapSummary =
    gap.realKaggleCompleteRubricPct !== null
      ? gap.realKaggleWeightedReadinessPct !== null
        ? `${formatAdaptivePct(gap.realKaggleCompleteRubricPct, 1)} complete, ${formatAdaptivePct(gap.realKaggleWeightedReadinessPct, 1)} weighted field presence`
        : `${formatAdaptivePct(gap.realKaggleCompleteRubricPct, 1)} complete`
      : "unavailable";
  const weights = skillsAndRubric.rubric.weights;

  const allSkills = skillsAndRubric.skills.top20;
  const visibleSkills = showAllSkills
    ? allSkills
    : allSkills.slice(0, SKILLS_DEFAULT_VISIBLE_ROWS);

  const chartData = slice.byLayoutFamily.map((row) => ({
    ...row,
    displayFormatLabel: formatLayoutLabel(row.layoutFamily, row.layoutLabel),
  }));

  const companionTable = {
    caption: "CV readiness and required-field completeness by CV format",
    columns: [
      { key: "format", header: "CV Format" },
      { key: "cvs", header: "CVs", align: "end" as const },
      {
        key: "complete",
        header: "All Required Fields Present",
        align: "end" as const,
      },
      {
        key: "incomplete",
        header: "Missing Required Fields",
        align: "end" as const,
      },
      { key: "completePct", header: "Complete %", align: "end" as const },
      {
        key: "weightedPct",
        header: "Weighted Field Presence",
        align: "end" as const,
      },
    ],
    rows: chartData.map((row) => ({
      format: row.displayFormatLabel,
      cvs: formatInt(row.cvCount),
      complete: formatInt(row.completeRubricCount),
      incomplete: formatInt(row.incompleteRubricCount),
      completePct: formatPct(row.completeRubricPct, 1),
      weightedPct:
        row.weightedFieldReadinessPct !== null
          ? formatPct(row.weightedFieldReadinessPct, 1)
          : "—",
    })),
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left (7 cols): CV Readiness by Format Horizontal Stacked BarChart */}
      <ChartCard
        title="CV Readiness by Format"
        description={`Standardized CV formats (${formatAdaptivePct(gap.syntheticCompleteRubricPct, 1)} required-field completeness) vs. External Real CVs (${realKaggleGapSummary}).`}
        className="lg:col-span-7"
        badge={
          slice.isFiltered ? (
            <Badge variant="info" shape="pill" size="sm">
              {activeScopeLabel}
            </Badge>
          ) : undefined
        }
        legend={
          <div className="flex flex-wrap items-center gap-3 font-sans text-xs text-fg-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-xs bg-chart-1"
              />
              <span>All Required Fields Present</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 rounded-xs bg-chart-6"
              />
              <span>Missing Required Fields</span>
            </span>
          </div>
        }
        state={slice.isEmptySlice ? "empty" : "ready"}
        emptyMessage="No candidate CVs match the selected CV source and skills-per-CV filters."
        height={285}
        summaryText={
          !slice.isEmptySlice
            ? `Candidate CV pool slice showing ${formatInt(slice.totalCvs)} CVs across ${formatInt(slice.byLayoutFamily.length)} formats (${formatInt(slice.completeRubricCount)} with all required fields present, ${formatInt(slice.incompleteRubricCount)} missing required fields).`
            : undefined
        }
        companionTable={companionTable}
      >
        <ResponsiveChartSlot height={285}>
          <BarChart
            data={chartData}
            layout="vertical"
            margin={{ top: 8, right: 16, left: 4, bottom: 4 }}
            title="CV Readiness by Format"
            aria-label="CV Readiness by Format horizontal stacked bar chart"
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
              dataKey="displayFormatLabel"
              width={148}
              axisLine={false}
              tickLine={false}
              tick={CHART_AXIS_TICK_STYLE}
            />
            <RechartsTooltip
              cursor={{ fill: CHART_TOKENS.cursorFill }}
              content={formatReadinessTooltipRenderer}
              isAnimationActive={false}
            />
            <Bar
              dataKey="completeRubricCount"
              name="All Required Fields Present"
              stackId="readiness"
              fill={CHART_TOKENS.series1}
              isAnimationActive={false}
            />
            <Bar
              dataKey="incompleteRubricCount"
              name="Missing Required Fields"
              stackId="readiness"
              fill={CHART_TOKENS.series6}
              radius={[0, 4, 4, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveChartSlot>
      </ChartCard>

      {/* Right (5 cols): Talent Skills & Screening Fields */}
      <Card className="flex flex-col justify-between rounded-xl border-border-token-subtle bg-surface-card shadow-ag-sm lg:col-span-5">
        <div>
          <CardHeader className="gap-3 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle as="h3">
                  Talent Skills &amp; Screening Fields
                </CardTitle>
                <CardDescription className="mt-1">
                  {activeTab === "skills"
                    ? `Most prevalent skills across ${formatInt(slice.corpusTotalCvs)} candidate CVs.`
                    : `Field weights: ${formatInt(weights.coreSkillsPct)}% skills · ${formatInt(weights.relevantExperiencePct)}% experience · ${formatInt(weights.projectImpactDescriptionsPct)}% impact · ${formatInt(weights.educationAndCertificationsPct)}% education/certs.`}
                </CardDescription>
              </div>
              {isFiltered ? (
                <Badge variant="neutral" shape="tag" size="sm">
                  {formatHrScopeBadgeLabel(
                    skillsAndRubric.nonFilteredScopeLabel,
                  )}
                </Badge>
              ) : null}
            </div>

            <div className="border-t border-border-token-subtle/70 pt-3">
              <div
                role="tablist"
                aria-label="Talent Skills and Screening Fields view"
                className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border-token-subtle bg-surface-subtle/80 p-1"
              >
                <button
                  id={skillsTabId}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === "skills"}
                  aria-controls={panelId}
                  onClick={() => setActiveTab("skills")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    activeTab === "skills"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Top Skills
                </button>
                <button
                  id={fieldsTabId}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === "fields"}
                  aria-controls={panelId}
                  onClick={() => setActiveTab("fields")}
                  className={cn(
                    "inline-flex min-h-7 items-center rounded-md px-2.5 py-1 font-sans text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                    activeTab === "fields"
                      ? "bg-surface-card text-fg-primary shadow-ag-xs"
                      : "text-fg-secondary hover:text-fg-primary",
                  )}
                >
                  Screening Fields
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div
              id={panelId}
              role="tabpanel"
              aria-labelledby={
                activeTab === "skills" ? skillsTabId : fieldsTabId
              }
              className="flex flex-col gap-3"
            >
              {activeTab === "skills" ? (
                <>
                  <ul className="flex flex-col gap-2">
                    {visibleSkills.map((item) => (
                      <li
                        key={item.skill}
                        className="flex flex-col gap-1 rounded-lg border border-border-token-subtle/70 bg-surface-subtle/40 px-3 py-2"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-sans text-xs font-semibold text-fg-primary">
                            {item.skill}
                          </span>
                          <span className="font-mono text-xs font-semibold tabular-nums text-fg-primary">
                            {formatInt(item.cvCount)}{" "}
                            <span className="font-sans font-normal text-fg-secondary">
                              ({formatPct(item.cvSharePct, 1)})
                            </span>
                          </span>
                        </div>

                        <div
                          aria-hidden="true"
                          className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                        >
                          {item.cvSharePct > 0 ? (
                            <div
                              className="h-full rounded-full bg-navy-900"
                              style={{
                                width: `${Math.min(100, Math.max(2, item.cvSharePct))}%`,
                              }}
                            />
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>

                  {allSkills.length > SKILLS_DEFAULT_VISIBLE_ROWS ? (
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowAllSkills((prev) => !prev)}
                        className="h-7 px-2.5 text-xs text-fg-link hover:text-fg-primary"
                      >
                        {showAllSkills
                          ? "Show fewer"
                          : `Show all ${formatInt(allSkills.length)}`}
                      </Button>
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  <ul className="flex flex-col gap-2">
                    {skillsAndRubric.rubric.fieldPresence.map((field) => {
                      const displayLabel = formatScreeningFieldLabel(
                        field.key,
                        field.label,
                      );
                      const missingCount = Math.max(
                        0,
                        field.totalCvs - field.count,
                      );
                      return (
                        <li
                          key={field.key}
                          title={`${displayLabel}: ${formatInt(field.count)} of ${formatInt(field.totalCvs)} CVs present${
                            missingCount > 0
                              ? ` (${formatInt(missingCount)} missing)`
                              : ""
                          }`}
                          className="flex flex-col gap-1 rounded-lg border border-border-token-subtle/70 bg-surface-subtle/40 px-3 py-2"
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-sans text-xs font-semibold text-fg-primary">
                              {displayLabel}
                            </span>
                            <span className="font-mono text-xs font-semibold tabular-nums text-fg-primary">
                              {formatAdaptivePct(field.pct, 1)}
                              {missingCount > 0 ? (
                                <>
                                  <span className="font-sans font-normal text-fg-muted">
                                    {" · "}
                                  </span>
                                  <span className="font-sans font-semibold text-status-warning-fg">
                                    {formatInt(missingCount)} missing
                                  </span>
                                </>
                              ) : (
                                <span className="font-sans font-normal text-fg-secondary">
                                  {" "}
                                  ({formatInt(field.count)}/
                                  {formatInt(field.totalCvs)})
                                </span>
                              )}
                            </span>
                          </div>

                          <div
                            aria-hidden="true"
                            className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                          >
                            {field.pct > 0 ? (
                              <div
                                className="h-full rounded-full bg-navy-900"
                                style={{
                                  width: `${Math.min(100, Math.max(2, field.pct))}%`,
                                }}
                              />
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  <p className="font-sans text-xs text-fg-muted">
                    Measures CV field presence only — not candidate-to-job match
                    scores.
                  </p>
                </>
              )}
            </div>
          </CardContent>
        </div>
      </Card>
    </div>
  );
}
