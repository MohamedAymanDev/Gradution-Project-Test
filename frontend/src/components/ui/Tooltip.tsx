import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

export interface TooltipProps {
  readonly content: ReactNode;
  readonly children: ReactElement<HTMLAttributes<HTMLElement>>;
  readonly side?: "top" | "bottom" | "start" | "end";
  readonly delayDuration?: number;
  readonly disabled?: boolean;
  readonly className?: string;
}

const SIDE_CLASSES: Record<NonNullable<TooltipProps["side"]>, string> = {
  top: "bottom-full start-1/2 mb-2 -translate-x-1/2",
  bottom: "top-full start-1/2 mt-2 -translate-x-1/2",
  start: "end-full top-1/2 me-2 -translate-y-1/2",
  end: "start-full top-1/2 ms-3 -translate-y-1/2",
};

export function Tooltip({
  content,
  children,
  side = "top",
  delayDuration = 300,
  disabled = false,
  className,
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();
  const hoverTimerRef = useRef<number | null>(null);

  function clearHoverTimer() {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }

  useEffect(() => {
    return () => clearHoverTimer();
  }, []);

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (disabled || !isValidElement(children)) {
    return children;
  }

  const existingDescribedBy = children.props["aria-describedby"];
  const describedBy = open
    ? [existingDescribedBy, tooltipId].filter(Boolean).join(" ")
    : existingDescribedBy;

  const trigger = cloneElement(children, {
    "aria-describedby": describedBy,
  });

  function handleMouseEnter() {
    clearHoverTimer();
    hoverTimerRef.current = window.setTimeout(() => {
      setOpen(true);
    }, delayDuration);
  }

  function handleMouseLeave() {
    clearHoverTimer();
    setOpen(false);
  }

  function handleFocus() {
    clearHoverTimer();
    setOpen(true);
  }

  function handleBlur() {
    clearHoverTimer();
    setOpen(false);
  }

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {trigger}
      {open ? (
        <span
          id={tooltipId}
          role="tooltip"
          className={cn(
            "pointer-events-none absolute z-70 max-w-[240px] rounded-sm bg-navy-900 px-2.5 py-1.5 font-sans text-xs leading-snug font-medium whitespace-nowrap text-fg-inverse shadow-ag-md",
            SIDE_CLASSES[side],
            className,
          )}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}
