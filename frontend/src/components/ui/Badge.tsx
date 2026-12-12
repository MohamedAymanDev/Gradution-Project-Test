import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center border font-sans text-xs leading-tight font-semibold whitespace-nowrap",
  {
    variants: {
      variant: {
        success:
          "border-status-success-border bg-status-success-bg text-status-success-fg",
        warning:
          "border-status-warning-border bg-status-warning-bg text-status-warning-fg",
        error:
          "border-status-error-border bg-status-error-bg text-status-error-fg",
        info: "border-status-info-border bg-status-info-bg text-status-info-fg",
        neutral:
          "border-status-neutral-border bg-status-neutral-bg text-status-neutral-fg",
        gold: "border-gold-500/40 bg-gold-100 text-gold-text-on-tint",
      },
      size: {
        sm: "min-h-5 gap-1 px-1.5 py-0.5",
        md: "min-h-6 gap-1.5 px-2 py-0.5",
      },
      shape: {
        pill: "rounded-full",
        tag: "rounded-sm",
      },
    },
    defaultVariants: {
      variant: "neutral",
      size: "md",
      shape: "pill",
    },
  },
);

const DOT_COLOR_MAP: Record<
  NonNullable<VariantProps<typeof badgeVariants>["variant"]>,
  string
> = {
  success: "bg-status-success-base",
  warning: "bg-status-warning-base",
  error: "bg-status-error-base",
  info: "bg-status-info-base",
  neutral: "bg-status-neutral-base",
  gold: "bg-gold-700",
};

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  readonly dot?: boolean;
  readonly icon?: ReactNode;
}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge(
  {
    className,
    variant = "neutral",
    size = "md",
    shape = "pill",
    dot = false,
    icon,
    children,
    ...props
  },
  ref,
) {
  const safeVariant = variant ?? "neutral";

  return (
    <span
      ref={ref}
      className={cn(badgeVariants({ variant: safeVariant, size, shape }), className)}
      {...props}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT_COLOR_MAP[safeVariant])}
        />
      ) : null}
      {icon ? (
        <span aria-hidden="true" className="inline-flex shrink-0 items-center">
          {icon}
        </span>
      ) : null}
      <span>{children}</span>
    </span>
  );
});
