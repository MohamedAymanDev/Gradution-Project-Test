import { cva, type VariantProps } from "class-variance-authority";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from "lucide-react";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const alertVariants = cva(
  "relative flex w-full items-start gap-3 rounded-lg border px-4 py-3.5 font-sans",
  {
    variants: {
      variant: {
        info: "border-status-info-border bg-status-info-bg text-status-info-fg",
        warning:
          "border-status-warning-border bg-status-warning-bg text-status-warning-fg",
        error:
          "border-status-error-border bg-status-error-bg text-status-error-fg",
        success:
          "border-status-success-border bg-status-success-bg text-status-success-fg",
      },
    },
    defaultVariants: {
      variant: "info",
    },
  },
);

export type AlertVariant = NonNullable<
  VariantProps<typeof alertVariants>["variant"]
>;

export interface AlertProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title">,
    VariantProps<typeof alertVariants> {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly icon?: ReactNode;
  readonly action?: ReactNode;
  readonly onDismiss?: () => void;
}

function renderDefaultIcon(variant: AlertVariant): ReactNode {
  const iconClass = "mt-0.5 h-[18px] w-[18px] shrink-0";
  switch (variant) {
    case "success":
      return <CheckCircle2 aria-hidden="true" className={iconClass} />;
    case "warning":
      return <AlertTriangle aria-hidden="true" className={iconClass} />;
    case "error":
      return <XCircle aria-hidden="true" className={iconClass} />;
    case "info":
    default:
      return <Info aria-hidden="true" className={iconClass} />;
  }
}

export const Alert = forwardRef<HTMLDivElement, AlertProps>(function Alert(
  {
    className,
    variant = "info",
    role,
    title,
    description,
    icon,
    action,
    onDismiss,
    children,
    ...props
  },
  ref,
) {
  const resolvedVariant: AlertVariant = variant ?? "info";
  const resolvedRole = role ?? (resolvedVariant === "error" ? "alert" : "status");

  return (
    <div
      ref={ref}
      role={resolvedRole}
      className={cn(alertVariants({ variant: resolvedVariant }), className)}
      {...props}
    >
      {icon ?? renderDefaultIcon(resolvedVariant)}
      <div className="min-w-0 flex-1">
        <div className="text-sm leading-snug font-semibold">{title}</div>
        {description ? (
          <div className="mt-1 text-[13px] leading-relaxed opacity-95">
            {description}
          </div>
        ) : null}
        {children ? (
          <div className="mt-1 text-[13px] leading-relaxed">{children}</div>
        ) : null}
      </div>
      {action ? <div className="ms-auto shrink-0">{action}</div> : null}
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss alert"
          className="ms-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm opacity-80 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
});
