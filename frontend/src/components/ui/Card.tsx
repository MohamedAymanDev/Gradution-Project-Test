import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * Agentica Tier 1 Card (`09_Cards_and_Surface_System.md`).
 * Solid `#FFFFFF` (`bg-surface-card`), `border-border-token-subtle`, `rounded-lg` (12px),
 * `shadow-ag-sm` — strictly zero glassmorphism / backdrop-blur.
 */
const cardVariants = cva("rounded-lg border transition-shadow duration-ag-fast", {
  variants: {
    variant: {
      default: "border-border-token-subtle bg-surface-card text-fg-primary shadow-ag-sm",
      interactive:
        "border-border-token-subtle bg-surface-card text-fg-primary shadow-ag-xs hover:border-border-token-strong hover:shadow-ag-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light",
      subtle: "border-border-token-subtle bg-surface-subtle text-fg-primary shadow-none",
      dark: "rounded-xl border-border-token-gold/35 bg-surface-dark-card text-fg-inverse shadow-ag-sm",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

export interface CardProps
  extends HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof cardVariants> {}

export const Card = forwardRef<HTMLDivElement, CardProps>(function Card(
  { className, variant = "default", ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn(cardVariants({ variant }), className)}
      {...props}
    />
  );
});

export const CardHeader = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(function CardHeader({ className, ...props }, ref) {
  return (
    <div
      ref={ref}
      className={cn("flex flex-col gap-1.5 p-4 md:p-6", className)}
      {...props}
    />
  );
});

export interface CardTitleProps extends HTMLAttributes<HTMLHeadingElement> {
  readonly as?: "h1" | "h2" | "h3" | "h4";
}

export const CardTitle = forwardRef<HTMLHeadingElement, CardTitleProps>(
  function CardTitle({ className, as: Tag = "h2", children, ...props }, ref) {
    return (
      <Tag
        ref={ref}
        className={cn(
          "font-display text-lg leading-snug font-semibold tracking-tight text-current",
          className,
        )}
        {...props}
      >
        {children}
      </Tag>
    );
  },
);

export const CardDescription = forwardRef<
  HTMLParagraphElement,
  HTMLAttributes<HTMLParagraphElement>
>(function CardDescription({ className, ...props }, ref) {
  return (
    <p
      ref={ref}
      className={cn("font-sans text-[13px] leading-relaxed text-fg-secondary", className)}
      {...props}
    />
  );
});

export const CardContent = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(function CardContent({ className, ...props }, ref) {
  return (
    <div
      ref={ref}
      className={cn("p-4 pt-0 md:p-6 md:pt-0", className)}
      {...props}
    />
  );
});

export const CardFooter = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(function CardFooter({ className, ...props }, ref) {
  return (
    <div
      ref={ref}
      className={cn(
        "flex items-center gap-3 border-t border-border-token-subtle p-4 md:px-6 md:py-4",
        className,
      )}
      {...props}
    />
  );
});
