import { createElement, type ReactNode } from "react";
import { type TooltipContentProps } from "recharts";
import {
  AnalyticsChartTooltip,
  type AnalyticsTooltipRow,
} from "../components/AnalyticsChartTooltip";

/**
 * Canonical Agentica chart token bindings (`11_Data_Visualization_System.md` §2 & §4).
 * Consumes `--ag-color-chart-*` and surface tokens exclusively — zero hardcoded hex colors.
 * Minimum tick font size is strictly 12px (`fontSize: 12`).
 */
export const CHART_TOKENS = {
  series1: "var(--ag-color-chart-1)",
  series2: "var(--ag-color-chart-2)",
  series3: "var(--ag-color-chart-3)",
  series4: "var(--ag-color-chart-4)",
  series5: "var(--ag-color-chart-5)",
  series6: "var(--ag-color-chart-6)",
  other: "var(--ag-color-chart-other)",
  gridline: "var(--ag-color-chart-gridline)",
  axisTick: "var(--ag-color-chart-axis-tick)",
  surfaceCard: "var(--ag-color-surface-card)",
  cursorFill: "var(--ag-color-surface-hover)",
} as const;

export const CHART_AXIS_TICK_STYLE = {
  fontSize: 12,
  fill: CHART_TOKENS.axisTick,
  fontFamily: "var(--ag-font-sans)",
} as const;

/**
 * Adapts Recharts `TooltipContentProps` into `AnalyticsChartTooltip`.
 */
export function createRechartsTooltipRenderer(options: {
  readonly formatValue?: (value: number, dataKey: string) => string;
  readonly labelMap?: Readonly<Record<string, string>>;
  readonly footnote?:
    | ReactNode
    | ((label: string, rawRecord: Record<string, unknown> | null) => ReactNode);
}) {
  return function renderRechartsCustomTooltip(props: TooltipContentProps) {
    if (!props.active || !props.payload || props.payload.length === 0) {
      return null;
    }

    const labelStr = props.label !== undefined ? String(props.label) : "";
    const firstPayload = props.payload[0]?.payload as
      | Record<string, unknown>
      | undefined;

    const rows: AnalyticsTooltipRow[] = props.payload
      .filter(
        (entry) => typeof entry.value === "number" && Number.isFinite(entry.value),
      )
      .map((entry, idx) => {
        const keyStr = String(entry.dataKey ?? entry.name ?? idx);
        const numericVal = Number(entry.value);
        const displayLabel =
          options.labelMap?.[keyStr] ??
          (entry.name !== undefined ? String(entry.name) : keyStr);
        const formattedValue = options.formatValue
          ? options.formatValue(numericVal, keyStr)
          : numericVal.toLocaleString("en-US");
        const colorToken =
          typeof entry.color === "string" && entry.color.length > 0
            ? entry.color
            : CHART_TOKENS.series1;

        return {
          key: `${keyStr}-${idx}`,
          label: displayLabel,
          formattedValue,
          colorToken,
        };
      });

    const resolvedFootnote =
      typeof options.footnote === "function"
        ? options.footnote(labelStr, firstPayload ?? null)
        : options.footnote;

    return createElement(AnalyticsChartTooltip, {
      active: props.active,
      title: labelStr,
      rows,
      footnote: resolvedFootnote,
    });
  };
}
