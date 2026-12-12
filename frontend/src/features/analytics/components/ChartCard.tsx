import { BarChart3, Table2 } from "lucide-react";
import { useState, type ReactElement, type ReactNode } from "react";
import { ResponsiveContainer } from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { ICON_STROKE_WIDTH } from "@/lib/layoutTokens";
import { cn } from "@/lib/utils";
import { DepartmentErrorState } from "./DepartmentErrorState";

export interface CompanionTableColumn {
  readonly key: string;
  readonly header: string;
  readonly align?: "start" | "end";
}

export interface CompanionTableSpec {
  readonly caption: string;
  readonly columns: readonly CompanionTableColumn[];
  readonly rows: readonly Readonly<Record<string, ReactNode>>[];
}

export interface ChartCardProps {
  readonly title: string;
  readonly description?: ReactNode;
  readonly badge?: ReactNode;
  readonly legend?: ReactNode;
  readonly state: "loading" | "error" | "empty" | "ready";
  readonly errorMessage?: string;
  readonly onRetry?: () => void;
  readonly emptyMessage?: string;
  readonly height?: number;
  readonly summaryText?: string;
  readonly children?: ReactNode;
  readonly disclosure?: ReactNode;
  readonly companionTable?: CompanionTableSpec;
  readonly className?: string;
}

/**
 * Safely mounts Recharts `<ResponsiveContainer>` only when `ResizeObserver` exists
 * in the host environment, preventing unhandled jsdom ReferenceErrors while keeping
 * `initialDimension` deterministic when `ResizeObserver` is present.
 */
export function ResponsiveChartSlot({
  height = 280,
  children,
}: {
  readonly height?: number;
  readonly children: ReactElement;
}) {
  const canObserveResize = typeof ResizeObserver !== "undefined";

  if (!canObserveResize) {
    return (
      <div
        data-testid="chart-responsive-fallback"
        style={{ minHeight: `${height}px` }}
        className="flex w-full items-center justify-center rounded-md border border-border-token-subtle bg-surface-subtle px-4 py-6 text-center font-sans text-xs text-fg-secondary"
      >
        Interactive chart canvas requires browser layout measurement; use the Data table toggle above to inspect exact figures.
      </div>
    );
  }

  return (
    <div style={{ width: "100%", height: `${height}px` }}>
      <ResponsiveContainer
        width="100%"
        height={height}
        initialDimension={{ width: 640, height }}
      >
        {children}
      </ResponsiveContainer>
    </div>
  );
}

export function ChartCard({
  title,
  description,
  badge,
  legend,
  state,
  errorMessage,
  onRetry,
  emptyMessage = "No snapshot records available for this visualization.",
  height = 280,
  summaryText,
  children,
  disclosure,
  companionTable,
  className,
}: ChartCardProps) {
  const [showTable, setShowTable] = useState(false);
  const hasCompanionTable =
    state === "ready" && Boolean(companionTable && companionTable.rows.length > 0);

  return (
    <Card
      aria-busy={state === "loading" || undefined}
      className={cn(
        "flex flex-col rounded-xl border-border-token-subtle bg-surface-card shadow-ag-sm",
        className,
      )}
    >
      <CardHeader className="gap-3 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <CardTitle as="h3">{title}</CardTitle>
            {description ? (
              <CardDescription className="mt-1">{description}</CardDescription>
            ) : null}
          </div>

          {hasCompanionTable ? (
            <button
              type="button"
              aria-expanded={showTable}
              onClick={() => setShowTable((prev) => !prev)}
              className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-md border border-border-token-subtle bg-surface-subtle/70 px-2.5 py-1 font-sans text-xs font-medium text-fg-secondary transition-colors hover:border-border-token-default hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11"
            >
              <Table2
                aria-hidden="true"
                strokeWidth={ICON_STROKE_WIDTH.default}
                className="h-3.5 w-3.5"
              />
              <span>{showTable ? "Hide table" : "Data table"}</span>
            </button>
          ) : null}
        </div>

        {badge || legend ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-token-subtle/70 pt-3">
            {badge ? <div className="flex items-center">{badge}</div> : <span />}
            {legend ? (
              <div className="flex flex-wrap items-center gap-2">{legend}</div>
            ) : null}
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between gap-4">
        {state === "loading" ? (
          <Skeleton
            style={{ height: `${height}px` }}
            className="w-full rounded-md"
          />
        ) : null}

        {state === "error" ? (
          <DepartmentErrorState
            title={`${title} Unavailable`}
            message={errorMessage ?? "Required analytics snapshot failed to load."}
            onRetry={onRetry}
          />
        ) : null}

        {state === "empty" ? (
          <div
            style={{ minHeight: `${height}px` }}
            className="flex flex-col items-center justify-center gap-2 rounded-md border border-border-token-subtle bg-surface-subtle p-6 text-center"
          >
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface-card text-fg-muted shadow-ag-xs">
              <BarChart3
                aria-hidden="true"
                strokeWidth={ICON_STROKE_WIDTH.large}
                className="h-6 w-6"
              />
            </span>
            <p className="font-sans text-[13px] text-fg-secondary">
              {emptyMessage}
            </p>
          </div>
        ) : null}

        {state === "ready" ? (
          <>
            <div className="flex flex-col gap-4">
              {summaryText ? <p className="sr-only">{summaryText}</p> : null}
              <div>{children}</div>

              {companionTable && companionTable.rows.length > 0 ? (
                <div
                  className={cn(
                    showTable
                      ? "overflow-x-auto rounded-lg border border-border-token-subtle bg-surface-subtle/60 p-3"
                      : "sr-only",
                  )}
                >
                  <table className="w-full border-collapse text-start font-sans text-xs">
                    <caption className="sr-only">{companionTable.caption}</caption>
                    <thead>
                      <tr className="border-b border-border-token-subtle text-fg-secondary">
                        {companionTable.columns.map((col) => (
                          <th
                            key={col.key}
                            scope="col"
                            className={cn(
                              "px-2.5 py-2 font-semibold",
                              col.align === "end" ? "text-end" : "text-start",
                            )}
                          >
                            {col.header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-token-subtle text-fg-primary">
                      {companionTable.rows.map((row, rowIndex) => (
                        <tr key={rowIndex}>
                          {companionTable.columns.map((col) => (
                            <td
                              key={col.key}
                              className={cn(
                                "px-2.5 py-2",
                                col.align === "end" &&
                                  "text-end font-mono tabular-nums",
                              )}
                            >
                              {row[col.key]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>

            {disclosure}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
