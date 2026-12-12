import { Lock } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { ICON_STROKE_WIDTH } from "@/lib/layoutTokens";
import { formatDepartmentLabel } from "../lib/formatters";
import { type DepartmentKey } from "../schemas/common.schema";
import { type Phase2BlockedAiCatalogResult } from "../selectors/analyticAiSelectors";
import { DisclosureBanner } from "./DisclosureBanner";

export interface BlockedAiCatalogSectionProps {
  readonly catalog: Phase2BlockedAiCatalogResult;
  readonly departmentFilter: "all" | DepartmentKey;
}

export function BlockedAiCatalogSection({
  catalog,
  departmentFilter,
}: BlockedAiCatalogSectionProps) {
  const filteredItems =
    departmentFilter === "all"
      ? catalog.items
      : catalog.items.filter((item) => item.department === departmentFilter);

  return (
    <section
      aria-labelledby="blocked-phase2-ai-heading"
      className="flex flex-col gap-3 border-t border-border-token-subtle pt-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock
            aria-hidden="true"
            strokeWidth={ICON_STROKE_WIDTH.default}
            className="h-4 w-4 text-fg-muted"
          />
          <h3
            id="blocked-phase2-ai-heading"
            className="font-display text-sm font-semibold text-fg-primary"
          >
            Phase 2 Blocked AI Catalog ({filteredItems.length})
          </h3>
        </div>
        <Badge variant="neutral" shape="tag" size="sm">
          Read-Only Governance Disclosure
        </Badge>
      </div>

      <p className="font-sans text-xs leading-relaxed text-fg-secondary">
        Catalog insights requiring Phase 2 live backend telemetry, verified timestamps, or LLM synthesis are explicitly withheld in Phase 1 rather than simulated or fabricated.
      </p>

      {catalog.disclosureNote ? (
        <DisclosureBanner
          variant="warning"
          title="Partial Phase 2 Catalog Inspection"
          description={catalog.disclosureNote}
        />
      ) : null}

      {filteredItems.length === 0 ? (
        <p className="rounded-md border border-border-token-subtle bg-surface-subtle p-3 font-sans text-xs text-fg-secondary">
          No blocked Phase 2 AI catalog entries match the selected filter in the currently inspected snapshots.
        </p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filteredItems.map((item) => (
            <Card key={item.id} variant="subtle" className="p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="neutral" shape="tag" size="sm">
                    {item.id}
                  </Badge>
                  <Badge variant="neutral" shape="tag" size="sm">
                    {formatDepartmentLabel(item.department)}
                  </Badge>
                </div>
                <Badge variant="neutral" shape="pill" size="sm">
                  Phase 2 · Blocked
                </Badge>
              </div>
              <h4 className="mt-2 font-sans text-[13px] font-semibold text-fg-primary">
                {item.name}
              </h4>
              <dl className="mt-2 flex flex-col gap-1 font-sans text-xs text-fg-secondary">
                <div>
                  <dt className="inline font-semibold text-fg-primary">
                    Blocking Reason:{" "}
                  </dt>
                  <dd className="inline">{item.limitations}</dd>
                </div>
                <div>
                  <dt className="inline font-semibold text-fg-primary">
                    Required Evidence:{" "}
                  </dt>
                  <dd className="inline">{item.evidenceSource}</dd>
                </div>
              </dl>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
