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
import { AnalyticsChartTooltip } from "../components/AnalyticsChartTooltip";
import { CHART_TOKENS } from "../lib/chartTokens";
import { EmailAnalyticsSchema } from "../schemas/email.schema";
import { FinanceAnalyticsSchema } from "../schemas/finance.schema";
import { HrAnalyticsSchema } from "../schemas/hr.schema";
import { type AnalyticsBundle } from "../services/analyticsLoader";
import { ExecutiveOverviewView } from "./ExecutiveOverviewView";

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
            height: 230,
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            bottom: 230,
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

describe("ExecutiveOverviewView", () => {
  it("renders 4 plain-language KPIs with department drill-downs, Monthly Spend Trend with 3-stat strip, priority Key Risks & Alerts, quick-action chips, and passes axe", async () => {
    const bundle = buildFullBundle();
    const onOpenAiDrawer = vi.fn();
    const onSelectDepartmentTab = vi.fn();

    const { container } = render(
      <ExecutiveOverviewView
        status="ready"
        bundle={bundle}
        onRetry={vi.fn()}
        onOpenAiDrawer={onOpenAiDrawer}
        onSelectDepartmentTab={onSelectDepartmentTab}
      />,
    );

    // 1. Card 1 — Invoice Spend
    expect(
      screen.getByRole("heading", { name: "Invoice Spend" }),
    ).toBeTruthy();
    expect(screen.getByText("$529.2K")).toBeTruthy();
    expect(
      screen.getByText("10,000 invoices · Avg $23.5K/mo"),
    ).toBeTruthy();
    expect(screen.getByText("-3.75% YTD")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Open Finance workspace" }),
    );
    expect(onSelectDepartmentTab).toHaveBeenLastCalledWith("finance");

    // 2. Card 2 — Email Security (keeps BEC & "not confirmed loss" in tooltip note)
    expect(
      screen.getByRole("heading", { name: "Email Security" }),
    ).toBeTruthy();
    expect(screen.getByText("7 Fraud Alerts")).toBeTruthy();
    expect(screen.getByText("$31.9K requested in emails")).toBeTruthy();
    expect(screen.getByText("Attempted · Not Loss")).toBeTruthy();
    expect(screen.getByText(/NOT confirmed financial loss/)).toBeTruthy();

    // 3. Card 3 — Candidate CV Pool (plain-language screening readiness note)
    expect(
      screen.getByRole("heading", { name: "Candidate CV Pool" }),
    ).toBeTruthy();
    expect(screen.getByText("97.6%")).toBeTruthy();
    expect(screen.getByText("2,050 CVs · Field completeness")).toBeTruthy();
    expect(screen.getByText("18 Duplicate Emails")).toBeTruthy();
    expect(screen.queryByText("hr_02 Ready")).toBeNull();
    expect(
      screen.getByText(/Weighted screening field readiness/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open HR workspace" }));
    expect(onSelectDepartmentTab).toHaveBeenLastCalledWith("hr");

    // 4. Card 4 — Policy Coverage + both Email drill-down arrows
    expect(
      screen.getByRole("heading", { name: "Policy Coverage" }),
    ).toBeTruthy();
    expect(screen.getByText("50% Gap")).toBeTruthy();
    expect(
      screen.getByText("40 of 80 urgent emails uncovered"),
    ).toBeTruthy();
    expect(screen.getByText("Legal & Support: 0 Docs")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Governance" })).toBeNull();

    const emailWorkspaceBtns = screen.getAllByRole("button", {
      name: "Open Email workspace",
    });
    expect(emailWorkspaceBtns.length).toBe(2);
    fireEvent.click(emailWorkspaceBtns[0]!);
    expect(onSelectDepartmentTab).toHaveBeenLastCalledWith("email");
    fireEvent.click(emailWorkspaceBtns[1]!);
    expect(onSelectDepartmentTab).toHaveBeenLastCalledWith("email");

    // 5. Row 2 Left — Monthly Spend Trend AreaChart, 3-stat strip, Data table toggle
    expect(
      screen.getByRole("heading", { name: "Monthly Spend Trend" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Invoice spend across 22 complete months (Jan 25 – Oct 26).",
      ),
    ).toBeTruthy();
    expect(container.querySelectorAll("svg.recharts-surface").length).toBe(1);

    expect(screen.getByText("Highest Month")).toBeTruthy();
    expect(screen.getByText("Lowest Month")).toBeTruthy();
    expect(screen.getByText("Avg. Monthly Spend")).toBeTruthy();
    expect(screen.getByText("$23.5K")).toBeTruthy();

    const tableToggle = screen.getByRole("button", { name: "Data table" });
    expect(tableToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(tableToggle);
    expect(
      screen
        .getByRole("button", { name: "Hide table" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    expect(screen.getByText("$22,682.25")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide table" }));

    // 6. Row 2 Right — Key Risks & Alerts (priority ordered) + 3 Active pill
    expect(
      screen.getByRole("heading", { name: "Key Risks & Alerts" }),
    ).toBeTruthy();
    expect(screen.getByText("3 Active")).toBeTruthy();
    expect(screen.getByText("High Priority")).toBeTruthy();
    expect(screen.getByText("Medium")).toBeTruthy();
    expect(screen.getByText("Info")).toBeTruthy();
    expect(
      screen.getByText(
        /\$31\.9K in 7 spoofed wire requests \(not in invoices\) · Fake domain: company-interna1-billing\.com/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Invoice Price Variances" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /896 cross-vendor price outliers for review · Top spend vendor: Luxor Furniture \(\$20K\)/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", {
        name: "Duplicate Profiles & Incomplete CVs",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /78 duplicate names · 50 external CVs missing required fields/,
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Audit" }));
    expect(onOpenAiDrawer).toHaveBeenLastCalledWith("email");

    fireEvent.click(screen.getByRole("button", { name: "Investigate" }));
    expect(onOpenAiDrawer).toHaveBeenLastCalledWith("finance");

    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(onOpenAiDrawer).toHaveBeenLastCalledWith("hr");

    fireEvent.click(
      screen.getByRole("button", {
        name: /Data governance & access rules \(4 restricted policies withheld · 0 validation errors\)/,
      }),
    );
    expect(onOpenAiDrawer).toHaveBeenLastCalledWith("all");

    // 7. Row 3 — Compact Analytic AI Banner + 3 Quick-Action Chips
    fireEvent.click(
      screen.getByRole("button", { name: "Simulate Vendor Discount" }),
    );
    expect(onOpenAiDrawer).toHaveBeenLastCalledWith("finance");

    fireEvent.click(
      screen.getByRole("button", { name: "Compare Fraud vs. Spend" }),
    );
    expect(onOpenAiDrawer).toHaveBeenLastCalledWith("email");

    fireEvent.click(
      screen.getByRole("button", { name: "Explore Top HR Skills" }),
    );
    expect(onOpenAiDrawer).toHaveBeenLastCalledWith("hr");

    fireEvent.click(screen.getByRole("button", { name: "Launch Analytic AI" }));
    expect(onOpenAiDrawer).toHaveBeenLastCalledWith("all");

    // 8. Department workspace footer navigation
    fireEvent.click(screen.getByRole("button", { name: "Email" }));
    expect(onSelectDepartmentTab).toHaveBeenCalledWith("email");

    // 9. Zero accessibility violations
    const a11y = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11y.violations).toEqual([]);
  });

  it("hides KPI drill-down arrows and footer links when departments are omitted from visibleDepartments", () => {
    const bundle = buildFullBundle();
    render(
      <ExecutiveOverviewView
        status="ready"
        bundle={bundle}
        onRetry={vi.fn()}
        onOpenAiDrawer={vi.fn()}
        onSelectDepartmentTab={vi.fn()}
        visibleDepartments={[]}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Open Finance workspace" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Open Email workspace" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Open HR workspace" }),
    ).toBeNull();
    expect(screen.queryByText("Department Workspaces")).toBeNull();
  });

  it("handles unavailable YTD comparison and surfaces non-zero invalid rows in guardrails footer", () => {
    const base = buildFullBundle();
    if (base.finance.status !== "ready") {
      throw new Error("Expected Finance analytics to be ready");
    }

    const modifiedBundle: AnalyticsBundle = {
      ...base,
      finance: {
        status: "ready",
        data: {
          ...base.finance.data,
          overview: {
            ...base.finance.data.overview,
            ytdVsSplyPct: null,
          },
          dataQuality: {
            ...base.finance.data.dataQuality,
            rejectedRows: 2,
          },
        },
      },
    };

    render(
      <ExecutiveOverviewView
        status="ready"
        bundle={modifiedBundle}
        onRetry={vi.fn()}
        onOpenAiDrawer={vi.fn()}
        onSelectDepartmentTab={vi.fn()}
      />,
    );

    expect(screen.getByText("YTD Unavailable")).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: /2 validation errors/,
      }),
    ).toBeTruthy();
  });

  it("isolates a single-module failure (HR error), decrements Active risk pill to 2 Active, and avoids fabricating zero invalid rows", () => {
    const base = buildFullBundle();
    const degradedBundle: AnalyticsBundle = {
      ...base,
      hr: {
        status: "error",
        message: "HR analytics snapshot is currently unavailable.",
      },
    };

    render(
      <ExecutiveOverviewView
        status="ready"
        bundle={degradedBundle}
        onRetry={vi.fn()}
        onOpenAiDrawer={vi.fn()}
        onSelectDepartmentTab={vi.fn()}
      />,
    );

    // Finance, Email, and Policy Coverage KPIs remain healthy
    expect(screen.getByText("$529.2K")).toBeTruthy();
    expect(screen.getByText("7 Fraud Alerts")).toBeTruthy();
    expect(screen.getByText("50% Gap")).toBeTruthy();
    expect(screen.getByText("2 Active")).toBeTruthy();

    // Talent Pool KPI & HR risk isolate the error cleanly
    expect(screen.getByText("Snapshot Error")).toBeTruthy();
    expect(
      screen.getAllByText("HR analytics snapshot is currently unavailable.")
        .length,
    ).toBe(2);
    expect(
      screen.getByRole("button", { name: "Review" }).hasAttribute("disabled"),
    ).toBe(true);

    // Cross-module validation errors are marked unavailable rather than fabricated as 0
    expect(
      screen.getByRole("button", {
        name: /cross-module validation error count unavailable/,
      }),
    ).toBeTruthy();
    expect(screen.queryByText(/0 validation errors/)).toBeNull();
  });

  it("renders the global error state and retries when all department snapshots fail", () => {
    const onRetry = vi.fn();
    const failedBundle: AnalyticsBundle = {
      finance: { status: "error", message: "Finance snapshot unavailable." },
      email: { status: "error", message: "Email snapshot unavailable." },
      hr: { status: "error", message: "HR snapshot unavailable." },
    };

    render(
      <ExecutiveOverviewView
        status="ready"
        bundle={failedBundle}
        onRetry={onRetry}
        onOpenAiDrawer={vi.fn()}
        onSelectDepartmentTab={vi.fn()}
      />,
    );

    const globalAlert = screen.getByRole("alert");
    expect(
      within(globalAlert).getByText("Executive Overview Unavailable"),
    ).toBeTruthy();
    expect(
      within(globalAlert).getByText(/Finance, Email, and HR analytics data/),
    ).toBeTruthy();
    fireEvent.click(within(globalAlert).getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders the loading layout without exposing stale executive data", () => {
    const { container } = render(
      <ExecutiveOverviewView
        status="loading"
        bundle={null}
        onRetry={vi.fn()}
        onOpenAiDrawer={vi.fn()}
        onSelectDepartmentTab={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Loading Executive Overview")).toBeTruthy();
    expect(container.querySelectorAll('[aria-busy="true"]').length).toBe(6);
    expect(screen.queryByText("$529.2K")).toBeNull();
    expect(screen.queryByText("Launch Analytic AI")).toBeNull();
  });

  it("renders PD-05 token-styled AnalyticsChartTooltip rows and footnote", () => {
    render(
      <AnalyticsChartTooltip
        active={true}
        title="Jan 25"
        rows={[
          {
            key: "spend",
            label: "Monthly Spend",
            formattedValue: "$22,682.25",
            colorToken: CHART_TOKENS.series1,
          },
        ]}
        footnote="441 invoices · Historical record"
      />,
    );

    expect(screen.getByText("Jan 25")).toBeTruthy();
    expect(screen.getByText("Monthly Spend")).toBeTruthy();
    expect(screen.getByText("$22,682.25")).toBeTruthy();
    expect(screen.getByText("441 invoices · Historical record")).toBeTruthy();
  });
});
