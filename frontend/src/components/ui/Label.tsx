import { forwardRef, type LabelHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface LabelProps extends LabelHTMLAttributes<HTMLLabelElement> {
  readonly htmlFor: string;
  readonly required?: boolean;
  readonly optional?: boolean;
}

export const Label = forwardRef<HTMLLabelElement, LabelProps>(function Label(
  { className, htmlFor, required = false, optional = false, children, ...props },
  ref,
) {
  return (
    <label
      ref={ref}
      htmlFor={htmlFor}
      className={cn(
        "mb-1.5 inline-flex items-center font-sans text-[13px] leading-snug font-medium text-fg-primary peer-disabled:cursor-not-allowed peer-disabled:text-fg-disabled",
        className,
      )}
      {...props}
    >
      <span>{children}</span>
      {required ? (
        <span aria-hidden="true" className="ms-1 text-status-error-base">
          *
        </span>
      ) : null}
      {!required && optional ? (
        <span className="ms-1.5 text-xs font-normal text-fg-muted">
          (Optional)
        </span>
      ) : null}
    </label>
  );
});
