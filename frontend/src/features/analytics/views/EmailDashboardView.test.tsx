import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import emailSnapshotRaw from "../../../../public/data/email-analytics.json?raw";
import financeSnapshotRaw from "../../../../public/data/finance-analytics.json?raw";
import hrSnapshotRaw from "../../../../public/data/hr-analytics.json?raw";
import { EmailAnalyticsSchema } from "../schemas/email.schema";
import { FinanceAnalyticsSchema } from "../schemas/finance.schema";
import { HrAnalyticsSchema } from "../schemas/hr.schema";
import { type AnalyticsBundle } from "../services/analyticsLoader";
import { EmailDashboardView } from "./EmailDashboardView";

class StubResizeObserver {
  private readonly callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element) {
    this.callback(
      [
        {
          target,
          contentRect: {
            width: 640,
            height: 275,
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            bottom: 275,
            right: 640,
            toJSON: () => ({}),
          },
        } as unknown as ResizeObserverEntry,
      ],
      this,
    );
  }
  unobserve() {}
  disconnect() {}
}

const originalResizeObserver = globalThis.ResizeObserver;

beforeEach(() => {
  globalThis.ResizeObserver =
    StubResizeObserver as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
  globalThis.ResizeObserver = originalResizeObserver;
});

function buildFullBundle(): AnalyticsBundle {
  return {
    finance: {
      status: "ready",
      data: FinanceAnalyticsSchema.parse(JSON.parse(financeSnapshotRaw)),
    },
    email: {
      status: "ready",
      data: EmailAnalyticsSchema.parse(JSON.parse(emailSnapshotRaw)),
    },
    hr: {
      status: "ready",
      data: HrAnalyticsSchema.parse(JSON.parse(hrSnapshotRaw)),
    },
  };
}

describe("EmailDashboardView", () => {
  it("renders ground-truth KPIs, exact BEC amount inside (i) popover, zero Not filtered noise when unfiltered, zero merged 5,293 total, zero .md filenames, and passes axe", async () => {
    const bundle = buildFullBundle();
    const onOpenAiDrawer = vi.fn();

    const { container } = render(
      <EmailDashboardView
        status="ready"
        bundle={bundle}
        onRetry={vi.fn()}
        onOpenAiDrawer={onOpenAiDrawer}
      />,
    );

    // Accessible sr-only h2 preserved; redundant masthead & duplicate Ask Email AI CTA omitted
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Email Department Overview",
      }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask Email AI" })).toBeNull();

    // 4 Executive KPI headlines
    expect(
      screen.getByRole("heading", { name: "Routed Email Sample" }),
    ).toBeTruthy();
    expect(screen.getByText("300")).toBeTruthy();
    expect(screen.getByText("80 high priority (26.7%)")).toBeTruthy();
    expect(screen.getByText("Sample Routing Set")).toBeTruthy();

    expect(
      screen.getByRole("heading", { name: "Attachment Rate" }),
    ).toBeTruthy();
    expect(screen.getByText("35.7%")).toBeTruthy();
    expect(
      screen.getByText("107 emails · 52.3% Finance + Legal"),
    ).toBeTruthy();
    expect(screen.getByText("Attachment Flag Only")).toBeTruthy();

    expect(
      screen.getByRole("heading", { name: "BEC Spoofing Attempts" }),
    ).toBeTruthy();
    expect(screen.getByText("$31.9K")).toBeTruthy();
    expect(screen.getByText("7 attempts · avg $4,550")).toBeTruthy();
    expect(screen.getByText("Attempted · Not Loss")).toBeTruthy();

    expect(
      screen.getByRole("heading", { name: "Offline Spam Rate" }),
    ).toBeTruthy();
    expect(screen.getByText("29.3%")).toBeTruthy();
    expect(
      screen.getByText("1,462 spam of 4,993 offline emails"),
    ).toBeTruthy();
    expect(screen.getByText("Offline Benchmark")).toBeTruthy();
    expect(screen.getByText(/Effective Jan 5, 2026/)).toBeTruthy();
    expect(screen.getByText(/Effective Feb 20, 2026/)).toBeTruthy();

    // Exact $31,850.00 inside BEC (i) tooltip + split/duplicate counters inside Offline Spam Rate (i) tooltip
    fireEvent.click(
      screen.getByRole("button", {
        name: "BEC Spoofing Attempts methodology note",
      }),
    );
    const becTooltip = screen.getByRole("tooltip");
    expect(becTooltip.textContent).toContain("$31,850.00");
    expect(becTooltip.textContent).toContain("NOT confirmed financial loss");
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Offline Spam Rate methodology note",
      }),
    );
    const offlineTooltip = screen.getByRole("tooltip");
    expect(offlineTooltip.textContent).toContain("70/15/15");
    expect(offlineTooltip.textContent).toContain("99 formatting-normalized");
    expect(offlineTooltip.textContent).toContain("43 cross-split overlap");
    fireEvent.keyDown(document, { key: "Escape" });

    // Zero "Not filtered" badges or Reset button when unfiltered
    expect(screen.queryByText(/Not filtered/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();

    // Strict dataset separation (never merged to 5,293), zero raw .md filenames, zero residual Stage/ML jargon
    const fullText = container.textContent ?? "";
    expect(fullText).not.toContain("5,293");
    expect(fullText).not.toContain("5293");
    expect(fullText).not.toMatch(/\.md\b/);
    expect(fullText).not.toContain("Stage 1");
    expect(fullText).not.toContain("Stage 2");
    expect(fullText).not.toContain("Zero-Ham");
    expect(fullText).not.toContain("Log10");
    expect(fullText.toLowerCase()).not.toContain("boolean");
    expect(fullText).not.toContain("fail-closed");

    // Uppercase HR formatting in select option & Policy Coverage Gap table
    const deptSelect = screen.getByLabelText("Department");
    expect(within(deptSelect).getByRole("option", { name: "HR" })).toBeTruthy();
    expect(fullText).not.toContain("Hr");

    // Recharts horizontal stacked BarChart rendered
    expect(container.querySelectorAll("svg.recharts-surface").length).toBe(1);

    // Zero WCAG / ARIA accessibility violations
    const a11y = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11y.violations).toEqual([]);
  }, 15000);

  it("filters live by Department and Priority, preserves BEC non-loss cue, handles empty slices safely across both Band 2 tabs, and resets cleanly", async () => {
    const bundle = buildFullBundle();
    const { container } = render(
      <EmailDashboardView
        status="ready"
        bundle={bundle}
        onRetry={vi.fn()}
        onOpenAiDrawer={vi.fn()}
      />,
    );

    const deptSelect = screen.getByLabelText("Department");
    const prioritySelect = screen.getByLabelText("Priority");

    const routedQueueCard = screen
      .getByRole("heading", { name: "Routed Email Sample" })
      .closest("div.rounded-xl") as HTMLElement;
    const attachmentRateCard = screen
      .getByRole("heading", { name: "Attachment Rate" })
      .closest("div.rounded-xl") as HTMLElement;

    // 1. Filter to finance + high -> 24 emails, 66.7% attachments, no redundant Finance + Legal suffix
    fireEvent.change(deptSelect, { target: { value: "finance" } });
    fireEvent.change(prioritySelect, { target: { value: "high" } });

    expect(within(routedQueueCard).getByText("24")).toBeTruthy();
    expect(
      within(routedQueueCard).getByText("24 high priority (100%)"),
    ).toBeTruthy();
    expect(within(attachmentRateCard).getByText("66.7%")).toBeTruthy();
    expect(within(attachmentRateCard).getByText("16 emails")).toBeTruthy();
    expect(screen.queryByText(/Finance \+ Legal/)).toBeNull();

    // Persistent visible non-loss cue stays on BEC card alongside Not filtered badges
    expect(screen.getByText("$31.9K")).toBeTruthy();
    expect(
      screen.getByText("7 attempts · attempted, not loss"),
    ).toBeTruthy();
    expect(
      screen.getAllByText("Not filtered · Routing Sample").length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      screen.getAllByText("Not filtered · Spam Dataset").length,
    ).toBeGreaterThanOrEqual(2);

    // 2. Filter to HR -> uppercase "Filtered (HR · High Priority)" scope badge
    fireEvent.change(deptSelect, { target: { value: "hr" } });
    expect(
      screen.getAllByText("Filtered (HR · High Priority)").length,
    ).toBeGreaterThanOrEqual(1);

    // 3. Empty slice safety: spam + high -> 0 emails, "—" attachment rate, clean empty states in BOTH Band 2 right tabs, zero NaN/null%
    fireEvent.change(deptSelect, { target: { value: "spam" } });
    expect(within(routedQueueCard).getByText("0")).toBeTruthy();
    expect(
      within(routedQueueCard).getByText("No matching sample emails"),
    ).toBeTruthy();
    expect(within(attachmentRateCard).getByText("—")).toBeTruthy();
    expect(
      screen.getByText(
        "No routed sample emails match the selected department and priority filters.",
      ),
    ).toBeTruthy();

    // Check Sender Domains tab empty state
    expect(
      screen.getByText(
        "No sender domain records match the selected department and priority filters.",
      ),
    ).toBeTruthy();

    // Switch to Attachments by Department tab and check empty state
    fireEvent.click(
      screen.getByRole("tab", { name: "Attachments by Department" }),
    );
    expect(
      screen.getByText(
        "No department attachment records match the selected department and priority filters.",
      ),
    ).toBeTruthy();

    const emptyText = container.textContent ?? "";
    expect(emptyText).not.toContain("NaN");
    expect(emptyText).not.toContain("null%");

    const a11yEmpty = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11yEmpty.violations).toEqual([]);

    // 4. Reset restores unfiltered baseline
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByText("300")).toBeTruthy();
    expect(screen.getByText("35.7%")).toBeTruthy();
    expect(screen.getByText("7 attempts · avg $4,550")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    expect(screen.queryByText(/Not filtered/)).toBeNull();
  }, 15000);

  it("switches across Attachments by Department, BEC Attempts (3 -> 7), and Top Keywords (5 -> 15 + Spam-Only Keywords)", async () => {
    const bundle = buildFullBundle();
    const { container } = render(
      <EmailDashboardView
        status="ready"
        bundle={bundle}
        onRetry={vi.fn()}
        onOpenAiDrawer={vi.fn()}
      />,
    );

    // 1. Band 2 Right — Attachments by Department tab
    fireEvent.click(
      screen.getByRole("tab", { name: "Attachments by Department" }),
    );
    const attachPanel = screen.getByRole("tabpanel", {
      name: "Attachments by Department",
    });
    expect(within(attachPanel).getByText("HR")).toBeTruthy();
    expect(within(attachPanel).getByText("66.7%")).toBeTruthy();
    expect(
      within(attachPanel).getByText(
        /Shows whether an attachment was flagged on the email/,
      ),
    ).toBeTruthy();

    // 2. Band 3 Left — BEC Attempts (7): defaults to 3 rows, expands to 7, collapses back
    fireEvent.click(screen.getByRole("tab", { name: "BEC Attempts (7)" }));
    const becPanel = screen.getByRole("tabpanel", {
      name: "BEC Attempts (7)",
    });
    expect(
      within(becPanel).getByRole("columnheader", { name: "Routing Label" }),
    ).toBeTruthy();
    expect(within(becPanel).getByText("Sample #098")).toBeTruthy();
    expect(within(becPanel).getByText("Sample #156")).toBeTruthy();
    expect(within(becPanel).queryByText("Sample #272")).toBeNull();
    expect(within(becPanel).queryByText(/dev_/)).toBeNull();
    expect(within(becPanel).getAllByText("Spam · Low").length).toBe(3);

    fireEvent.click(
      within(becPanel).getByRole("button", { name: "Show all 7 attempts" }),
    );
    expect(within(becPanel).getByText("Sample #272")).toBeTruthy();
    expect(within(becPanel).getByText("$8,750.00")).toBeTruthy();
    expect(within(becPanel).getAllByText("Spam · Low").length).toBe(7);

    fireEvent.click(
      within(becPanel).getByRole("button", { name: "Show fewer" }),
    );
    expect(within(becPanel).queryByText("Sample #272")).toBeNull();

    // 3. Band 3 Right — Spam Indicators & Keywords: Spam Patterns + Top Keywords (5 -> 15, 2-decimal lift, Spam-Only Keywords)
    expect(
      screen.getByRole("heading", { name: "Spam Indicators & Keywords" }),
    ).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Spam Patterns" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Top Keywords" }));
    const kwPanel = screen.getByRole("tabpanel", { name: "Top Keywords" });
    expect(
      within(kwPanel).getByRole("columnheader", { name: "In Spam" }),
    ).toBeTruthy();
    expect(
      within(kwPanel).getByRole("columnheader", { name: "In Non-Spam" }),
    ).toBeTruthy();
    expect(within(kwPanel).getByText("million")).toBeTruthy();
    expect(within(kwPanel).getByText("11.59x")).toBeTruthy();
    expect(within(kwPanel).getByText("11.50x")).toBeTruthy();
    expect(within(kwPanel).getByText("money")).toBeTruthy();
    expect(within(kwPanel).queryByText("news")).toBeNull();

    // Spam-Only Keywords rendered dynamically
    expect(
      within(kwPanel).getByText("Spam-Only Keywords (0% in Non-Spam)"),
    ).toBeTruthy();
    expect(within(kwPanel).getByText("meds (6.6%)")).toBeTruthy();
    expect(within(kwPanel).getByText("viagra (6.2%)")).toBeTruthy();

    fireEvent.click(
      within(kwPanel).getByRole("button", { name: "Show all 15" }),
    );
    expect(within(kwPanel).getByText("news")).toBeTruthy();
    expect(within(kwPanel).getByText("9.00x")).toBeTruthy();

    fireEvent.click(
      within(kwPanel).getByRole("button", { name: "Show fewer" }),
    );
    expect(within(kwPanel).queryByText("news")).toBeNull();

    expect(container.textContent ?? "").not.toMatch(/\.md\b/);
  });

  it("renders 4 KPI loading skeletons and DepartmentErrorState with onRetry", () => {
    const onRetry = vi.fn();
    const { container, rerender } = render(
      <EmailDashboardView
        status="loading"
        bundle={null}
        onRetry={onRetry}
        onOpenAiDrawer={vi.fn()}
      />,
    );

    expect(
      screen.getByLabelText("Loading Email Department Overview"),
    ).toBeTruthy();
    expect(container.querySelectorAll('[aria-busy="true"]').length).toBe(7);

    const failedBundle: AnalyticsBundle = {
      ...buildFullBundle(),
      email: {
        status: "error",
        message: "Email snapshot validation failed.",
      },
    };

    rerender(
      <EmailDashboardView
        status="ready"
        bundle={failedBundle}
        onRetry={onRetry}
        onOpenAiDrawer={vi.fn()}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(
      within(alert).getByText("Email Department Overview Unavailable"),
    ).toBeTruthy();
    expect(
      within(alert).getByText("Email snapshot validation failed."),
    ).toBeTruthy();
    expect(screen.queryByText("0")).toBeNull();

    fireEvent.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
