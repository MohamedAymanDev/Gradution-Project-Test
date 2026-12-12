import { useMemo } from "react";
import { Badge, type BadgeProps } from "@/components/ui/Badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/utils";
import { formatDepartmentLabel, formatInt } from "../lib/formatters";
import { type DepartmentKey } from "../schemas/common.schema";
import {
  selectPhase1AnalyticAiCards,
  selectPhase2BlockedAiCatalog,
  type AnalyticAiCard,
} from "../selectors/analyticAiSelectors";
import { type AnalyticsBundle } from "../services/analyticsLoader";
import { BlockedAiCatalogSection } from "./BlockedAiCatalogSection";
import { DepartmentErrorState } from "./DepartmentErrorState";
import { DisclosureBanner } from "./DisclosureBanner";
import { EvidencePayloadView } from "./EvidencePayloadView";

export type AnalyticAiFilter = "all" | DepartmentKey;

export interface AnalyticAiDrawerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly departmentFilter: AnalyticAiFilter;
  readonly onDepartmentFilterChange: (next: AnalyticAiFilter) => void;
  readonly status: "loading" | "ready";
  readonly bundle: AnalyticsBundle | null;
  readonly onRetry: () => void;
}

const FILTER_OPTIONS: readonly {
  readonly key: AnalyticAiFilter;
  readonly label: string;
}[] = [
  { key: "all", label: "All" },
  { key: "finance", label: "Finance" },
  { key: "email", label: "Email" },
  { key: "hr", label: "HR" },
];

function resolveAiCardReadinessBadge(card: AnalyticAiCard): {
  readonly variant: NonNullable<BadgeProps["variant"]>;
  readonly label: string;
} {
  if (card.status === "unavailable") {
    return { variant: "error", label: "Unavailable" };
  }
  const catalogReadiness = card.metadata?.data_readiness;
  if (catalogReadiness === "Partial") {
    return { variant: "warning", label: "Partial Readiness" };
  }
  if (catalogReadiness === "Blocked" || catalogReadiness === "Unavailable") {
    return { variant: "neutral", label: catalogReadiness };
  }
  return { variant: "success", label: "Ready" };
}

export function AnalyticAiDrawer({
  open,
  onOpenChange,
  departmentFilter,
  onDepartmentFilterChange,
  status,
  bundle,
  onRetry,
}: AnalyticAiDrawerProps) {
  const phase1Result = useMemo(
    () => (bundle ? selectPhase1AnalyticAiCards(bundle) : null),
    [bundle],
  );

  const phase2Blocked = useMemo(
    () => (bundle ? selectPhase2BlockedAiCatalog(bundle) : null),
    [bundle],
  );

  const filterCounts = useMemo(() => {
    const cards = phase1Result?.cards ?? [];
    return {
      all: cards.length,
      finance: cards.filter((c) => c.department === "finance").length,
      email: cards.filter((c) => c.department === "email").length,
      hr: cards.filter((c) => c.department === "hr").length,
    };
  }, [phase1Result]);

  const visibleCards = useMemo(() => {
    if (!phase1Result) return [];
    if (departmentFilter === "all") return phase1Result.cards;
    return phase1Result.cards.filter(
      (card) => card.department === departmentFilter,
    );
  }, [departmentFilter, phase1Result]);

  const hasIntegrityIssues =
    phase1Result !== null &&
    (phase1Result.integrity.missingExpectedPhase1Ids.length > 0 ||
      phase1Result.integrity.duplicateIdsAcrossCatalogs.length > 0 ||
      phase1Result.integrity.unmappedPhase1AiIds.length > 0);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Analytic AI — Grounded Phase 1 Evidence"
      description="Deterministic analytical findings, sensitivity simulations, and Phase 2 catalog governance bound strictly to validated L1–L2 snapshots."
      className="fixed inset-y-0 end-0 ms-auto h-dvh max-h-dvh w-full max-w-[680px] rounded-none sm:rounded-s-xl"
    >
      <div className="flex flex-col gap-5 pb-4">
        {/* Department Filter Pills */}
        <div
          role="group"
          aria-label="Filter Analytic AI insights by department"
          className="flex flex-wrap items-center gap-2 border-b border-border-token-subtle pb-3.5"
        >
          {FILTER_OPTIONS.map((opt) => {
            const isActive = departmentFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => onDepartmentFilterChange(opt.key)}
                className={cn(
                  "inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 py-1.5 font-sans text-xs font-semibold transition-colors duration-ag-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11",
                  isActive
                    ? "border-navy-900 bg-navy-900 text-fg-inverse shadow-ag-xs"
                    : "border-border-token-default bg-surface-card text-fg-secondary hover:border-border-token-strong hover:text-fg-primary",
                )}
              >
                <span>{opt.label}</span>
                <span className="font-mono tabular-nums">
                  ({formatInt(filterCounts[opt.key])})
                </span>
              </button>
            );
          })}
        </div>

        {status === "loading" || !phase1Result || !phase2Blocked ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton className="h-32 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
          </div>
        ) : phase1Result.status === "unavailable" ? (
          <DepartmentErrorState
            title="Analytic AI Catalog Unavailable"
            message={
              phase1Result.disclosureNote ??
              "All department snapshots failed to load."
            }
            onRetry={onRetry}
          />
        ) : (
          <>
            {phase1Result.disclosureNote ? (
              <DisclosureBanner
                variant="warning"
                title="Partial Analytic AI Catalog"
                description={phase1Result.disclosureNote}
              />
            ) : null}

            {hasIntegrityIssues ? (
              <DisclosureBanner
                variant="warning"
                title="Catalog Integrity Notice"
                description={[
                  phase1Result.integrity.missingExpectedPhase1Ids.length > 0
                    ? `Missing expected IDs: ${phase1Result.integrity.missingExpectedPhase1Ids.join(", ")}.`
                    : "",
                  phase1Result.integrity.duplicateIdsAcrossCatalogs.length > 0
                    ? `Duplicate IDs skipped: ${phase1Result.integrity.duplicateIdsAcrossCatalogs.join(", ")}.`
                    : "",
                  phase1Result.integrity.unmappedPhase1AiIds.length > 0
                    ? `Unmapped IDs: ${phase1Result.integrity.unmappedPhase1AiIds.join(", ")}.`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              />
            ) : null}

            {/* Phase 1 Grounded Cards */}
            <section
              aria-label="Phase 1 Grounded AI Evidence Cards"
              className="flex flex-col gap-4"
            >
              {visibleCards.length === 0 ? (
                <p className="rounded-xl border border-border-token-subtle bg-surface-subtle p-4 font-sans text-xs text-fg-secondary">
                  No Phase 1 Analytic AI cards are available for the selected department filter.
                </p>
              ) : (
                visibleCards.map((card) => {
                  const readinessBadge = resolveAiCardReadinessBadge(card);
                  return (
                    <Card key={card.id} className="rounded-xl shadow-ag-xs">
                      <CardHeader className="gap-2 p-5 pb-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="gold" shape="tag" size="sm">
                              {card.id}
                            </Badge>
                            <Badge variant="neutral" shape="tag" size="sm">
                              {formatDepartmentLabel(card.department)}
                            </Badge>
                            {card.metadata ? (
                              <Badge variant="neutral" shape="tag" size="sm">
                                {card.metadata.level}
                              </Badge>
                            ) : null}
                          </div>
                          <Badge variant={readinessBadge.variant} dot size="sm">
                            {readinessBadge.label}
                          </Badge>
                        </div>
                        <CardTitle as="h3" className="text-base">
                          {card.metadata?.name ?? card.id}
                        </CardTitle>
                        {card.metadata ? (
                          <CardDescription className="text-xs">
                            Source: {card.metadata.evidence_source}
                          </CardDescription>
                        ) : null}
                      </CardHeader>

                      <CardContent className="flex flex-col gap-3.5 p-5 pt-0">
                        {card.status === "ready" ? (
                          <EvidencePayloadView payload={card.payload} />
                        ) : (
                          <DisclosureBanner
                            variant="warning"
                            title="Evidence Unavailable"
                            description={card.unavailableReason}
                          />
                        )}

                        {card.metadata ? (
                          <details className="rounded-lg border border-border-token-subtle bg-surface-subtle/70">
                            <summary className="cursor-pointer list-none rounded-lg px-3.5 py-2 font-sans text-xs font-semibold text-fg-secondary select-none hover:text-fg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light">
                              Methodology &amp; Limitations
                            </summary>
                            <dl className="flex flex-col gap-1.5 border-t border-border-token-subtle bg-surface-card p-3.5 font-sans text-xs leading-relaxed text-fg-secondary">
                              <div>
                                <dt className="inline font-semibold text-fg-primary">
                                  Calculation Method:{" "}
                                </dt>
                                <dd className="inline">
                                  {card.metadata.calculation_method}
                                </dd>
                              </div>
                              <div>
                                <dt className="inline font-semibold text-fg-primary">
                                  Limitations:{" "}
                                </dt>
                                <dd className="inline">
                                  {card.metadata.limitations}
                                </dd>
                              </div>
                            </dl>
                          </details>
                        ) : null}
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </section>

            {/* Phase 2 Blocked AI Catalog */}
            <BlockedAiCatalogSection
              catalog={phase2Blocked}
              departmentFilter={departmentFilter}
            />
          </>
        )}
      </div>
    </Dialog>
  );
}
