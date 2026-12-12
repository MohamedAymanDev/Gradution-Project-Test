import { RotateCcw } from "lucide-react";
import { useId, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { ICON_STROKE_WIDTH } from "@/lib/layoutTokens";
import {
  formatSignedPct,
  formatSignedUsd,
  formatUsd,
} from "../lib/formatters";
import {
  simulateFinanceWhatIf,
  WHAT_IF_LIMITS,
  type FinanceWhatIfBaselines,
  type FinanceWhatIfInputs,
} from "../selectors/analyticAiSelectors";
import { DisclosureBanner } from "./DisclosureBanner";

export interface FinanceWhatIfSimulatorProps {
  readonly baselines: FinanceWhatIfBaselines;
}

type SimulatorFieldKey = keyof FinanceWhatIfInputs;

interface FieldConfig {
  readonly key: SimulatorFieldKey;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly helper: string;
}

const BASELINE_INPUTS: FinanceWhatIfInputs = {
  unitPriceDeltaPct: 0,
  qtyDeltaPct: 0,
  topVendorDiscountPct: 0,
};

const BASELINE_DRAFTS: Record<SimulatorFieldKey, string> = {
  unitPriceDeltaPct: "0",
  qtyDeltaPct: "0",
  topVendorDiscountPct: "0",
};

export function FinanceWhatIfSimulator({
  baselines,
}: FinanceWhatIfSimulatorProps) {
  const baseId = useId();
  const [inputs, setInputs] = useState<FinanceWhatIfInputs>(BASELINE_INPUTS);
  const [drafts, setDrafts] =
    useState<Record<SimulatorFieldKey, string>>(BASELINE_DRAFTS);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<SimulatorFieldKey, string>>
  >({});

  const fields: readonly FieldConfig[] = [
    {
      key: "unitPriceDeltaPct",
      label: "Unit Price Change (%)",
      min: WHAT_IF_LIMITS.unitPriceDeltaPct.min,
      max: WHAT_IF_LIMITS.unitPriceDeltaPct.max,
      step: 0.5,
      helper: `Range: ${WHAT_IF_LIMITS.unitPriceDeltaPct.min}% to +${WHAT_IF_LIMITS.unitPriceDeltaPct.max}%`,
    },
    {
      key: "qtyDeltaPct",
      label: "Quantity Change (%)",
      min: WHAT_IF_LIMITS.qtyDeltaPct.min,
      max: WHAT_IF_LIMITS.qtyDeltaPct.max,
      step: 0.5,
      helper: `Range: ${WHAT_IF_LIMITS.qtyDeltaPct.min}% to +${WHAT_IF_LIMITS.qtyDeltaPct.max}%`,
    },
    {
      key: "topVendorDiscountPct",
      label: `Top Vendor Discount % (${baselines.topVendorName})`,
      min: WHAT_IF_LIMITS.topVendorDiscountPct.min,
      max: WHAT_IF_LIMITS.topVendorDiscountPct.max,
      step: 0.5,
      helper: `Range: ${WHAT_IF_LIMITS.topVendorDiscountPct.min}% to ${WHAT_IF_LIMITS.topVendorDiscountPct.max}% (standalone basis)`,
    },
  ];

  function handleRangeChange(field: FieldConfig, rawValue: string) {
    const numeric = Number(rawValue);
    if (!Number.isFinite(numeric)) return;
    setInputs((prev) => ({ ...prev, [field.key]: numeric }));
    setDrafts((prev) => ({ ...prev, [field.key]: String(numeric) }));
    setFieldErrors((prev) => {
      if (!prev[field.key]) return prev;
      const copy = { ...prev };
      delete copy[field.key];
      return copy;
    });
  }

  function handleNumberChange(field: FieldConfig, rawValue: string) {
    setDrafts((prev) => ({ ...prev, [field.key]: rawValue }));

    const trimmed = rawValue.trim();
    if (trimmed.length === 0) {
      setFieldErrors((prev) => ({
        ...prev,
        [field.key]: "Enter a numeric percentage.",
      }));
      return;
    }

    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setFieldErrors((prev) => ({
        ...prev,
        [field.key]: "Enter a finite numeric percentage.",
      }));
      return;
    }

    if (parsed < field.min || parsed > field.max) {
      setFieldErrors((prev) => ({
        ...prev,
        [field.key]: `Must be between ${field.min}% and ${field.max}%.`,
      }));
      return;
    }

    setInputs((prev) => ({ ...prev, [field.key]: parsed }));
    setFieldErrors((prev) => {
      if (!prev[field.key]) return prev;
      const copy = { ...prev };
      delete copy[field.key];
      return copy;
    });
  }

  function handleReset() {
    setInputs(BASELINE_INPUTS);
    setDrafts(BASELINE_DRAFTS);
    setFieldErrors({});
  }

  const hasAnyError = Object.keys(fieldErrors).length > 0;
  const isBaseline =
    inputs.unitPriceDeltaPct === 0 &&
    inputs.qtyDeltaPct === 0 &&
    inputs.topVendorDiscountPct === 0 &&
    !hasAnyError;

  const simulation = simulateFinanceWhatIf(baselines, inputs);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="gold" shape="tag" size="sm">
            Simulated Scenario
          </Badge>
          <Badge variant="neutral" shape="pill" size="sm">
            {isBaseline ? "Baseline (0%)" : "Price × Qty Sensitivity"}
          </Badge>
        </div>

        <Button
          variant="outline"
          size="sm"
          disabled={isBaseline}
          onClick={handleReset}
          leftIcon={
            <RotateCcw
              strokeWidth={ICON_STROKE_WIDTH.default}
              className="h-3.5 w-3.5"
            />
          }
        >
          Reset to Baseline (0%)
        </Button>
      </div>

      {/* Synchronized Sliders + Numeric Inputs */}
      <div className="flex flex-col gap-3 rounded-md border border-border-token-subtle bg-surface-card p-3.5">
        {fields.map((field) => {
          const numberInputId = `${baseId}-${field.key}-number`;
          const sliderValue = Math.min(
            field.max,
            Math.max(field.min, inputs[field.key]),
          );
          return (
            <div
              key={field.key}
              className="grid grid-cols-1 items-start gap-2 sm:grid-cols-12 sm:gap-3"
            >
              <div className="sm:col-span-5">
                <Label htmlFor={numberInputId} className="mb-0.5">
                  {field.label}
                </Label>
                <div className="font-sans text-xs text-fg-muted">
                  {field.helper}
                </div>
              </div>

              <div className="flex items-center sm:col-span-4 sm:pt-2">
                <input
                  type="range"
                  aria-label={`${field.label} slider`}
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  value={sliderValue}
                  onChange={(e) => handleRangeChange(field, e.target.value)}
                  className="h-2 w-full cursor-pointer accent-navy-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light"
                />
              </div>

              <div className="sm:col-span-3">
                <Input
                  id={numberInputId}
                  type="number"
                  size="sm"
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  value={drafts[field.key]}
                  errorText={fieldErrors[field.key]}
                  onChange={(e) => handleNumberChange(field, e.target.value)}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Simulation Readout */}
      {simulation.status === "ok" ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Card variant="subtle" className="p-3">
              <div className="font-sans text-xs font-medium text-fg-secondary">
                Projected Invoice Spend
              </div>
              <div
                data-testid="fin-v13-projected-spend"
                className="mt-1 font-mono text-base font-bold tabular-nums text-fg-primary"
              >
                {formatUsd(simulation.projectedSpend)}
              </div>
              <div className="mt-0.5 font-sans text-xs text-fg-muted">
                Baseline: {formatUsd(simulation.baselines.totalSpend)}
              </div>
            </Card>

            <Card variant="subtle" className="p-3">
              <div className="font-sans text-xs font-medium text-fg-secondary">
                Spend Change vs. Baseline
              </div>
              <div
                data-testid="fin-v13-delta-usd"
                className="mt-1 font-mono text-base font-bold tabular-nums text-fg-primary"
              >
                {formatSignedUsd(simulation.deltaUsd)}
              </div>
              <div className="mt-0.5 font-sans text-xs text-fg-muted">
                Price {formatSignedPct(simulation.inputs.unitPriceDeltaPct, 1)} ·
                Qty {formatSignedPct(simulation.inputs.qtyDeltaPct, 1)}
              </div>
            </Card>

            <Card variant="subtle" className="p-3">
              <div className="font-sans text-xs font-medium text-fg-secondary">
                Standalone Top Vendor Savings
              </div>
              <div
                data-testid="fin-v13-vendor-savings"
                className="mt-1 font-mono text-base font-bold tabular-nums text-fg-primary"
              >
                {formatUsd(simulation.topVendorSavings)}
              </div>
              <div className="mt-0.5 font-sans text-xs text-fg-muted">
                Discount {simulation.inputs.topVendorDiscountPct.toFixed(1)}% on{" "}
                {simulation.baselines.topVendorName}
              </div>
            </Card>
          </div>

          <p className="font-sans text-xs leading-relaxed text-fg-secondary">
            {simulation.topVendorSavingsBasisNote.replace(
              "NOT subtracted from projectedSpend.",
              "not subtracted from Projected Invoice Spend.",
            )}
          </p>

          <ul className="flex list-disc flex-col gap-1 ps-5 font-sans text-xs text-fg-muted">
            {simulation.limitations.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      ) : (
        <DisclosureBanner
          variant="warning"
          title="Simulation Input or Baseline Guard"
          description={simulation.message}
        />
      )}
    </div>
  );
}
