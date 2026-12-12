import { ArrowRight, Info, RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Badge, type BadgeProps } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { ICON_STROKE_WIDTH } from "@/lib/layoutTokens";
import { cn } from "@/lib/utils";

export type KpiAccentTone = "navy" | "warning" | "info" | "gold";

const KPI_ACCENT_CLASS_MAP: Record<KpiAccentTone, string> = {
  navy: "border-s-[3px] border-s-navy-900",
  warning: "border-s-[3px] border-s-status-warning-base",
  info: "border-s-[3px] border-s-status-info-base",
  gold: "border-s-[3px] border-s-border-token-gold",
};

export interface KpiBadgeSpec {
  readonly text: string;
  readonly variant: NonNullable<BadgeProps["variant"]>;
  readonly dot?: boolean;
  readonly shape?: NonNullable<BadgeProps["shape"]>;
}

export interface KpiStatCardLoadingProps {
  readonly state: "loading";
  readonly label: string;
  readonly className?: string;
}

export interface KpiStatCardErrorProps {
  readonly state: "error";
  readonly label: string;
  readonly message: string;
  readonly onRetry?: () => void;
  readonly className?: string;
}

export interface KpiStatCardReadyProps {
  readonly state: "ready";
  readonly label: string;
  readonly accentTone?: KpiAccentTone;
  readonly icon?: ReactNode;
  readonly badge: KpiBadgeSpec;
  readonly primaryValue: string;
  readonly primaryMeta?: string;
  readonly sourceNote: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly className?: string;
}

export type KpiStatCardProps =
  | KpiStatCardLoadingProps
  | KpiStatCardErrorProps
  | KpiStatCardReadyProps;

export function KpiStatCard(props: KpiStatCardProps) {
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const infoId = useId();
  const infoContainerRef = useRef<HTMLDivElement | null>(null);

  const isPopoverOpen = pinnedOpen || hovered;

  useEffect(() => {
    if (!isPopoverOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPinnedOpen(false);
        setHovered(false);
      }
    }

    function handlePointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (
        infoContainerRef.current &&
        target &&
        !infoContainerRef.current.contains(target)
      ) {
        setPinnedOpen(false);
        setHovered(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [isPopoverOpen]);

  if (props.state === "loading") {
    return (
      <Card
        aria-busy="true"
        className={cn(
          "flex h-full flex-col justify-between rounded-xl p-5",
          props.className,
        )}
      >
        <div className="flex flex-col gap-3">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="mt-4 flex items-center justify-between">
          <Skeleton className="h-6 w-24 rounded-full" />
        </div>
      </Card>
    );
  }

  if (props.state === "error") {
    return (
      <Card
        className={cn(
          "flex h-full flex-col justify-between rounded-xl border-status-error-border p-5",
          props.className,
        )}
      >
        <div className="flex flex-col gap-2.5">
          <h2 className="font-sans text-sm font-semibold text-fg-primary">
            {props.label}
          </h2>
          <div>
            <Badge variant="error" dot size="sm">
              Snapshot Error
            </Badge>
          </div>
          <p className="font-sans text-xs leading-relaxed text-status-error-fg">
            {props.message}
          </p>
        </div>
        {props.onRetry ? (
          <div className="mt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={props.onRetry}
              leftIcon={
                <RefreshCw
                  strokeWidth={ICON_STROKE_WIDTH.default}
                  className="h-3.5 w-3.5"
                />
              }
            >
              Retry Snapshots
            </Button>
          </div>
        ) : null}
      </Card>
    );
  }

  const {
    label,
    accentTone,
    icon,
    badge,
    primaryValue,
    primaryMeta,
    sourceNote,
    actionLabel,
    onAction,
    className,
  } = props;

  return (
    <Card
      className={cn(
        "relative flex h-full flex-col justify-between overflow-visible rounded-xl border-border-token-subtle bg-surface-card p-5 shadow-ag-sm transition-shadow hover:shadow-ag-md",
        accentTone ? KPI_ACCENT_CLASS_MAP[accentTone] : null,
        isPopoverOpen ? "z-30" : null,
        className,
      )}
    >
      {/* Top Row: Icon + Title + Quiet Info Popover */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {icon ? (
              <span
                aria-hidden="true"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-fg-primary"
              >
                {icon}
              </span>
            ) : null}
            <h2 className="font-sans text-sm font-semibold text-fg-primary">
              {label}
            </h2>
          </div>

          <div
            ref={infoContainerRef}
            className="relative inline-flex shrink-0"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
          >
            <button
              type="button"
              aria-label={`${label} methodology note`}
              aria-expanded={isPopoverOpen}
              aria-describedby={infoId}
              onClick={() => {
                if (pinnedOpen) {
                  setPinnedOpen(false);
                  setHovered(false);
                } else {
                  setPinnedOpen(true);
                }
              }}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11 max-lg:min-w-11"
            >
              <Info
                aria-hidden="true"
                strokeWidth={ICON_STROKE_WIDTH.default}
                className="h-3.5 w-3.5"
              />
            </button>

            {isPopoverOpen ? (
              <div
                id={infoId}
                role="tooltip"
                className="absolute top-full right-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border-token-default bg-surface-elevated p-3 font-sans text-xs leading-relaxed font-normal whitespace-normal text-left text-fg-primary shadow-ag-lg"
              >
                {sourceNote}
              </div>
            ) : (
              <span id={infoId} className="sr-only">
                {sourceNote}
              </span>
            )}
          </div>
        </div>

        {/* Hero Metric + Single Concise Subtitle */}
        <div className="flex flex-col gap-1">
          <span className="font-display text-2xl leading-tight font-bold tracking-tight tabular-nums text-fg-primary xl:text-[28px]">
            {primaryValue}
          </span>
          {primaryMeta ? (
            <span className="font-sans text-xs text-fg-secondary">
              {primaryMeta}
            </span>
          ) : null}
        </div>
      </div>

      {/* Bottom Row: ONE Semantic Badge + Optional Compact Drill-Down Arrow */}
      <div className="mt-4 flex items-center justify-between gap-2 pt-1">
        <Badge
          variant={badge.variant}
          dot={badge.dot}
          shape={badge.shape ?? "pill"}
          size="sm"
        >
          {badge.text}
        </Badge>

        {actionLabel && onAction ? (
          <button
            type="button"
            onClick={onAction}
            aria-label={actionLabel}
            title={actionLabel}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border-token-subtle bg-surface-subtle/70 text-fg-secondary transition-colors hover:border-border-token-default hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light max-lg:min-h-11 max-lg:min-w-11"
          >
            <ArrowRight
              aria-hidden="true"
              strokeWidth={ICON_STROKE_WIDTH.default}
              className="h-3.5 w-3.5 rtl:rotate-180"
            />
          </button>
        ) : null}
      </div>
    </Card>
  );
}