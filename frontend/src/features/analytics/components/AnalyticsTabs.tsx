import { useRef, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import {
  getAnalyticsTabElementId,
  getAnalyticsTabPanelElementId,
} from "../lib/formatters";
import { type DepartmentKey } from "../schemas/common.schema";

export type AnalyticsTabKey = "executive" | DepartmentKey;

export interface AnalyticsTabItem {
  readonly key: AnalyticsTabKey;
  readonly label: string;
  readonly hasError?: boolean;
}

export interface AnalyticsTabsProps {
  readonly activeTab: AnalyticsTabKey;
  readonly onTabChange: (next: AnalyticsTabKey) => void;
  readonly items: readonly AnalyticsTabItem[];
  readonly idPrefix?: string;
}

export function AnalyticsTabs({
  activeTab,
  onTabChange,
  items,
  idPrefix = "analytics",
}: AnalyticsTabsProps) {
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function moveFocusAndActivate(index: number) {
    const clamped = ((index % items.length) + items.length) % items.length;
    const target = items[clamped];
    if (!target) return;
    onTabChange(target.key);
    buttonRefs.current[target.key]?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const isRtl =
      typeof document !== "undefined" &&
      (document.dir === "rtl" || document.documentElement.dir === "rtl");

    const nextKey = isRtl ? "ArrowLeft" : "ArrowRight";
    const prevKey = isRtl ? "ArrowRight" : "ArrowLeft";

    if (event.key === nextKey) {
      event.preventDefault();
      moveFocusAndActivate(index + 1);
    } else if (event.key === prevKey) {
      event.preventDefault();
      moveFocusAndActivate(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      moveFocusAndActivate(0);
    } else if (event.key === "End") {
      event.preventDefault();
      moveFocusAndActivate(items.length - 1);
    }
  }

  return (
    <div
      role="tablist"
      aria-label="Analytics department views"
      className="flex flex-wrap items-center gap-2 border-b border-border-token-default/75"
    >
      {items.map((item, index) => {
        const isSelected = item.key === activeTab;
        return (
          <button
            key={item.key}
            ref={(node) => {
              buttonRefs.current[item.key] = node;
            }}
            id={getAnalyticsTabElementId(idPrefix, item.key)}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-controls={getAnalyticsTabPanelElementId(idPrefix, item.key)}
            aria-label={
              item.hasError ? `${item.label} (data error)` : undefined
            }
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onTabChange(item.key)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={cn(
              "relative inline-flex min-h-11 items-center gap-2 rounded-t-md px-4 py-2.5 font-sans text-sm transition-colors duration-ag-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light",
              isSelected
                ? "font-semibold text-fg-primary"
                : "font-medium text-fg-secondary hover:bg-surface-card/70 hover:text-fg-primary",
            )}
          >
            <span>{item.label}</span>
            {item.hasError ? (
              <span
                aria-hidden="true"
                title="Data error"
                className="h-2 w-2 shrink-0 rounded-full bg-status-error-base"
              />
            ) : null}
            {isSelected ? (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2.5px] bg-navy-900"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
