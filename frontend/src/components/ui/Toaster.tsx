import { Toaster as SonnerToaster, type ToasterProps } from "sonner";

/**
 * Agentica Tier 1 Toaster (`12_Feedback_and_Status_System.md` §3.3 — `PD-04`).
 * Styled strictly with Agentica `--ag-*` tokens on `z-60` with `visibleToasts={3}`.
 */
export function Toaster(props: ToasterProps) {
  return (
    <SonnerToaster
      position="bottom-right"
      visibleToasts={3}
      closeButton
      className="z-60 font-sans"
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "z-60 flex w-[360px] max-w-[calc(100vw-32px)] items-start gap-3 rounded-lg border border-border-token-default border-s-[3px] border-s-slate-brand-600 bg-surface-elevated px-4 py-3.5 font-sans text-sm text-fg-primary shadow-ag-md",
          title: "font-sans text-sm font-semibold text-fg-primary",
          description: "mt-0.5 font-sans text-[13px] text-fg-secondary",
          actionButton:
            "ms-auto inline-flex h-8 items-center rounded-md bg-navy-900 px-3 text-xs font-medium text-fg-inverse hover:bg-navy-800",
          cancelButton:
            "inline-flex h-8 items-center rounded-md border border-border-token-default bg-surface-card px-3 text-xs font-medium text-fg-primary hover:bg-surface-hover",
          closeButton:
            "inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-muted hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-light",
          success: "border-s-status-success-base",
          warning: "border-s-status-warning-base",
          error: "border-s-status-error-base",
          info: "border-s-status-info-base",
        },
      }}
      {...props}
    />
  );
}
