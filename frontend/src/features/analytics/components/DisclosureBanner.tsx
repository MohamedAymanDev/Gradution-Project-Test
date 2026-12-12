import { type ReactNode } from "react";
import { Alert, type AlertVariant } from "@/components/ui/Alert";
import { cn } from "@/lib/utils";

export interface DisclosureBannerProps {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly variant?: AlertVariant;
  readonly appearance?: "footnote" | "alert";
  readonly role?: "note" | "status" | "alert";
  readonly action?: ReactNode;
  readonly className?: string;
}

const FOOTNOTE_ACCENT_CLASSES: Record<AlertVariant, string> = {
  info: "border-s-border-token-gold bg-surface-subtle/80 text-fg-secondary",
  warning:
    "border-s-status-warning-base bg-surface-subtle/85 text-fg-secondary",
  error: "border-s-status-error-base bg-status-error-bg/70 text-status-error-fg",
  success:
    "border-s-status-success-base bg-surface-subtle/80 text-fg-secondary",
};

/**
 * Epistemic & methodological disclosure component.
 * - `appearance="footnote"` (default): Restrained, editorial inline callout with a 2px
 *   semantic accent border so governance caveats support charts without overpowering them.
 * - `appearance="alert"`: Full `<Alert>` banner for top-level runtime degradation states.
 */
export function DisclosureBanner({
  title,
  description,
  children,
  variant = "info",
  appearance = "footnote",
  role = "note",
  action,
  className,
}: DisclosureBannerProps) {
  if (appearance === "alert" || action) {
    return (
      <Alert
        variant={variant}
        role={role}
        title={title}
        description={description}
        action={action}
        className={cn("py-3", className)}
      >
        {children}
      </Alert>
    );
  }

  return (
    <div
      role={role}
      className={cn(
        "rounded-e-md border border-border-token-subtle/70 border-s-2 px-3.5 py-2.5 font-sans text-xs leading-relaxed",
        FOOTNOTE_ACCENT_CLASSES[variant],
        className,
      )}
    >
      <span className="font-semibold text-fg-primary">{title}: </span>
      {description ? <span>{description}</span> : null}
      {children}
    </div>
  );
}
