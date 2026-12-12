import { type ReactNode } from "react";

export interface AnalyticsTooltipRow {
  readonly key: string;
  readonly label: string;
  readonly formattedValue: string;
  readonly colorToken: string;
}

export interface AnalyticsChartTooltipProps {
  readonly active?: boolean;
  readonly title?: string;
  readonly rows: readonly AnalyticsTooltipRow[];
  readonly footnote?: ReactNode;
}

/**
 * PD-05 Approved Elevated White Card Tooltip (`11_Data_Visualization_System.md` §4).
 * Uses `bg-surface-elevated`, `border-border-token-default`, `shadow-ag-md`, `rounded-md`.
 */
export function AnalyticsChartTooltip({
  active,
  title,
  rows,
  footnote,
}: AnalyticsChartTooltipProps) {
  if (!active || rows.length === 0) {
    return null;
  }

  return (
    <div className="max-w-[280px] rounded-md border border-border-token-default bg-surface-elevated px-3 py-2.5 font-sans shadow-ag-md">
      {title ? (
        <div className="mb-1.5 text-xs leading-snug font-semibold text-fg-primary">
          {title}
        </div>
      ) : null}
      <div className="flex flex-col gap-1">
        {rows.map((row) => (
          <div
            key={row.key}
            className="flex items-center justify-between gap-3 text-xs"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 text-fg-secondary">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-xs border border-border-token-subtle"
                style={{ backgroundColor: row.colorToken }}
              />
              <span className="truncate">{row.label}</span>
            </span>
            <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-fg-primary">
              {row.formattedValue}
            </span>
          </div>
        ))}
      </div>
      {footnote ? (
        <div className="mt-2 border-t border-border-token-subtle pt-1.5 text-xs leading-relaxed text-fg-secondary">
          {footnote}
        </div>
      ) : null}
    </div>
  );
}
