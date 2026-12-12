import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

const skeletonVariants = cva(
  "animate-pulse bg-ivory-100 motion-reduce:animate-none",
  {
    variants: {
      variant: {
        rect: "rounded-md",
        text: "h-3.5 w-full rounded-xs",
        circle: "rounded-full",
      },
    },
    defaultVariants: {
      variant: "rect",
    },
  },
);

export interface SkeletonProps
  extends HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof skeletonVariants> {}

export const Skeleton = forwardRef<HTMLDivElement, SkeletonProps>(
  function Skeleton({ className, variant = "rect", ...props }, ref) {
    return (
      <div
        ref={ref}
        aria-hidden="true"
        className={cn(skeletonVariants({ variant }), className)}
        {...props}
      />
    );
  },
);
