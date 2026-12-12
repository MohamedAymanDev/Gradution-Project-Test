import { AlertCircle } from "lucide-react";
import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface InputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  readonly id: string;
  readonly size?: "sm" | "md" | "lg";
  readonly hasError?: boolean;
  readonly helperText?: string;
  readonly errorText?: string;
  readonly leftIcon?: ReactNode;
  readonly rightAdornment?: ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<InputProps["size"]>, string> = {
  sm: "h-8 text-[13px]",
  md: "h-10 text-sm",
  lg: "h-11 text-sm",
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    className,
    size = "md",
    hasError = false,
    helperText,
    errorText,
    leftIcon,
    rightAdornment,
    "aria-invalid": ariaInvalidProp,
    "aria-describedby": ariaDescribedByProp,
    disabled,
    ...props
  },
  ref,
) {
  const isInvalid =
    hasError ||
    Boolean(errorText) ||
    ariaInvalidProp === true ||
    ariaInvalidProp === "true";

  const helperId = helperText ? `${id}-helper` : undefined;
  const errorId = errorText ? `${id}-error` : undefined;

  const describedByTokens = [ariaDescribedByProp, helperId, errorId].filter(
    (token): token is string => Boolean(token),
  );
  const describedBy =
    describedByTokens.length > 0 ? describedByTokens.join(" ") : undefined;

  return (
    <div className="w-full">
      <div className="relative flex items-center">
        {leftIcon ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute start-3 inline-flex items-center text-fg-muted"
          >
            {leftIcon}
          </span>
        ) : null}
        <input
          ref={ref}
          id={id}
          disabled={disabled}
          aria-invalid={isInvalid ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            "w-full rounded-md border bg-surface-input ps-3 pe-3 font-sans text-fg-primary shadow-ag-xs transition-colors duration-ag-fast placeholder:text-fg-muted focus-visible:outline-none disabled:cursor-not-allowed disabled:border-status-disabled-border disabled:bg-surface-disabled disabled:text-fg-disabled read-only:bg-surface-subtle",
            SIZE_CLASSES[size],
            leftIcon && "ps-9",
            rightAdornment && "pe-10",
            isInvalid
              ? "border-status-error-base focus-visible:border-status-error-base focus-visible:ring-2 focus-visible:ring-status-error-base/20"
              : "border-border-token-input hover:border-border-token-strong focus-visible:border-border-token-focus-light focus-visible:ring-2 focus-visible:ring-border-token-focus-light/20",
            className,
          )}
          {...props}
        />
        {rightAdornment ? (
          <div className="absolute end-2 inline-flex items-center">
            {rightAdornment}
          </div>
        ) : null}
      </div>

      {helperText && !errorText ? (
        <p id={helperId} className="mt-1.5 font-sans text-xs text-fg-secondary">
          {helperText}
        </p>
      ) : null}

      {errorText ? (
        <p
          id={errorId}
          role="status"
          aria-live="polite"
          className="mt-1.5 flex items-center gap-1.5 font-sans text-xs font-medium text-status-error-fg"
        >
          <AlertCircle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span>{errorText}</span>
        </p>
      ) : null}
    </div>
  );
});
