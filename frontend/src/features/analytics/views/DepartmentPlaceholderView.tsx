import { ArrowLeft, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { ICON_STROKE_WIDTH } from "@/lib/layoutTokens";
import { DepartmentErrorState } from "../components/DepartmentErrorState";
import { formatDepartmentLabel, formatInt } from "../lib/formatters";
import { type DepartmentKey } from "../schemas/common.schema";
import { selectPhase1AnalyticAiCards } from "../selectors/analyticAiSelectors";
import { type AnalyticsBundle } from "../services/analyticsLoader";

export interface DepartmentPlaceholderViewProps {
  readonly department: DepartmentKey;
  readonly status: "loading" | "ready";
  readonly bundle: AnalyticsBundle | null;
  readonly onRetry: () => void;
  readonly onOpenAiDrawer: (department: "all" | DepartmentKey) => void;
  readonly onBackToExecutive: () => void;
}

export function DepartmentPlaceholderView({
  department,
  status,
  bundle,
  onRetry,
  onOpenAiDrawer,
  onBackToExecutive,
}: DepartmentPlaceholderViewProps) {
  const departmentLabel = formatDepartmentLabel(department);

  if (status === "loading" || !bundle) {
    return (
      <Card aria-busy="true" className="rounded-xl p-6">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-6 w-56" />
          <Skeleton variant="text" className="w-80" />
          <Skeleton className="mt-2 h-24 w-full rounded-lg" />
        </div>
      </Card>
    );
  }

  const moduleResult = bundle[department];

  if (moduleResult.status === "error") {
    return (
      <DepartmentErrorState
        title={`${departmentLabel} Department Overview Unavailable`}
        message={moduleResult.message}
        onRetry={onRetry}
      />
    );
  }

  const aiCardsCount = selectPhase1AnalyticAiCards(bundle).cards.filter(
    (card) => card.department === department,
  ).length;

  return (
    <Card className="rounded-xl border-border-token-subtle bg-surface-card shadow-ag-sm">
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle as="h2">{departmentLabel} Department Overview</CardTitle>
          <Badge variant="success" dot size="sm">
            Snapshot Ready
          </Badge>
        </div>
        <CardDescription>
          Validated Phase 1 snapshot loaded for {departmentLabel}. Full
          interactive cube slicing and departmental charts are scheduled for the
          next implementation phase.
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        <div className="rounded-xl border border-border-token-subtle bg-surface-subtle/60 p-4 font-sans text-sm text-fg-secondary">
          <span className="font-semibold text-fg-primary">
            {formatInt(aiCardsCount)} grounded Analytic AI evidence card
            {aiCardsCount === 1 ? "" : "s"}
          </span>{" "}
          are already available for {departmentLabel} in the Analytic AI drawer.
        </div>
      </CardContent>

      <CardFooter className="flex flex-wrap items-center justify-between gap-3 py-4">
        <Button
          variant="outline"
          size="sm"
          onClick={onBackToExecutive}
          leftIcon={
            <ArrowLeft
              strokeWidth={ICON_STROKE_WIDTH.default}
              className="h-3.5 w-3.5 rtl:rotate-180"
            />
          }
        >
          Back to Executive Overview
        </Button>

        <Button
          variant="primary"
          size="sm"
          onClick={() => onOpenAiDrawer(department)}
          leftIcon={
            <Sparkles
              strokeWidth={ICON_STROKE_WIDTH.default}
              className="h-3.5 w-3.5 text-fg-gold-accent"
            />
          }
        >
          Inspect {departmentLabel} AI ({formatInt(aiCardsCount)})
        </Button>
      </CardFooter>
    </Card>
  );
}