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
import { FinanceDashboardView } from "./FinanceDashboardView";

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
            height: 295,
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            bottom: 295,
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

describe("FinanceDashboardView", () => {
  it("renders compact KPI headlines, readable (i) info popovers with exact figures, zero Full Ledger noise when unfiltered, clean executive metadata, and passes axe", async () => {
    const bundle = buildFullBundle();
    const onOpenAiDrawer = vi.fn();

    const { container } = render(
      <FinanceDashboardView
        status="ready"
        bundle={bundle}
        onRetry={vi.fn()}
        onOpenAiDrawer={onOpenAiDrawer}
      />,
    );

    // Accessible sr-only h2 preserved; redundant masthead & Ask Finance AI CTA omitted
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Finance Department Overview",
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Ask Finance AI" }),
    ).toBeNull();

    // Band 1 — Compact KPI headlines matching Executive Overview
    expect(
      screen.getByRole("heading", { name: "Invoice Spend" }),
    ).toBeTruthy();
    expect(screen.getByText("$529.2K")).toBeTruthy();
    expect(screen.getByText("10,000 invoices · Avg $52.92")).toBeTruthy();
    expect(screen.getByText("-3.75% YTD")).toBeTruthy();

    expect(
      screen.getByRole("heading", { name: "Avg. Monthly Spend" }),
    ).toBeTruthy();
    expect(screen.getByText("$23.5K")).toBeTruthy();
    expect(
      screen.getByText("22 complete months · Trailing 12m: $279.6K"),
    ).toBeTruthy();
    expect(screen.getByText("Jan 2025 – Oct 2026")).toBeTruthy();
    expect(screen.queryByText(/Nov pacing/)).toBeNull();

    expect(
      screen.getByRole("heading", { name: "Vendor Concentration" }),
    ).toBeTruthy();
    expect(screen.getByText("Diversified")).toBeTruthy();
    expect(screen.getByText("30 vendors · Top 5 = 18.1%")).toBeTruthy();
    expect(screen.getByText("HHI 334.5")).toBeTruthy();

    expect(
      screen.getByRole("heading", { name: "Email Amounts" }),
    ).toBeTruthy();
    expect(screen.getByText("$156.1K")).toBeTruthy();
    expect(screen.getByText("40 finance emails")).toBeTruthy();
    expect(screen.getByText("Separate from invoices")).toBeTruthy();

    // Repetitive "Full Ledger" badges & inline text are hidden when unfiltered
    expect(screen.queryByText("Full Ledger")).toBeNull();
    expect(screen.queryByText(/· Full Ledger/)).toBeNull();

    // Clicking (i) opens readable w-72 right-aligned popover with exact cent-level figures & dismisses on Escape
    const invoiceInfoBtn = screen.getByRole("button", {
      name: "Invoice Spend methodology note",
    });
    expect(invoiceInfoBtn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(invoiceInfoBtn);
    expect(invoiceInfoBtn.getAttribute("aria-expanded")).toBe("true");
    const popover = screen.getByRole("tooltip");
    expect(popover.className).toContain("w-72");
    expect(popover.className).toContain("right-0");
    expect(popover.className).toContain("whitespace-normal");
    expect(within(popover).getByText(/\$529,182\.36/)).toBeTruthy();

    // Accessibility check on the open info popover trigger + tooltip
    const a11yWithPopover = await axe.run(invoiceInfoBtn.parentElement!, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11yWithPopover.violations).toEqual([]);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(invoiceInfoBtn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("tooltip")).toBeNull();

    // Exact cent-level figures remain accessible for Avg. Monthly Spend & Email-Referenced Amounts
    fireEvent.click(
      screen.getByRole("button", {
        name: "Avg. Monthly Spend methodology note",
      }),
    );
    expect(screen.getByRole("tooltip").textContent).toContain("$23,510.26");
    expect(screen.getByRole("tooltip").textContent).toContain("$279,587.14");
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Email Amounts methodology note",
      }),
    );
    expect(screen.getByRole("tooltip").textContent).toContain("$156,100.00");
    fireEvent.keyDown(document, { key: "Escape" });

    // Band 2 Left — Monthly Spend Trend (2025 vs 2026 -> By Quarter + Data table toggle)
    expect(
      screen.getByRole("heading", { name: "Monthly Spend Trend" }),
    ).toBeTruthy();
    expect(container.querySelectorAll("svg.recharts-surface").length).toBe(1);
    expect(
      screen.getAllByText("Nov* Partial").length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText("Nov* 30d Run-Rate").length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText(
        "Nov* actual: $11,956.75 (15/30 days, through Nov 15, 2026). Run-rate is not a forecast.",
      ),
    ).toBeTruthy();

    expect(
      container.querySelectorAll(".recharts-area-dots circle").length,
    ).toBe(10);
    const lineDotCounts = Array.from(
      container.querySelectorAll(".recharts-line-dots"),
    ).map((dotsGroup) => dotsGroup.querySelectorAll("circle").length);
    expect(lineDotCounts).toEqual([12, 1, 1]);
    expect(
      container.querySelectorAll(".recharts-reference-line").length,
    ).toBe(1);

    const dataTableBtn = screen.getByRole("button", { name: "Data table" });
    fireEvent.click(dataTableBtn);
    expect(screen.getByText("Nov (Partial)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide table" }));

    fireEvent.click(screen.getByRole("tab", { name: "By Quarter" }));
    expect(screen.getByText("2026-Q4*")).toBeTruthy();
    expect(
      screen.getByText("2026-Q4* reflects partial quarter through Nov 15, 2026"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "2026-Q4* covers Oct plus 15 days of Nov through Nov 15, 2026.",
      ),
    ).toBeTruthy();

    // Band 2 Right — Spend Distribution (By Sector horizontal bars + Top Vendors show all toggle)
    expect(
      screen.getByRole("heading", { name: "Spend Distribution" }),
    ).toBeTruthy();
    const sectorsPanel = screen.getByRole("tabpanel", {
      name: "By Sector (5)",
    });
    expect(
      within(sectorsPanel).getByText("Industrial & Construction"),
    ).toBeTruthy();

    expect(
      screen.getByText("Spend share across mapped vendor sectors."),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Derived static vendor-to-sector mapping (not part of the source invoice ledger or ERP vendor master).",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/invoices\.csv/)).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Top Vendors (30)" }));
    expect(
      screen.getByText("Ranked vendor spend (30 active vendors)."),
    ).toBeTruthy();
    const vendorsPanel = screen.getByRole("tabpanel", {
      name: "Top Vendors (30)",
    });
    expect(within(vendorsPanel).getByText("Luxor Furniture")).toBeTruthy();
    expect(within(vendorsPanel).queryByText("Zamalek Catering")).toBeNull();
    fireEvent.click(
      within(vendorsPanel).getByRole("button", { name: "Show all (30)" }),
    );
    expect(within(vendorsPanel).getByText("Zamalek Catering")).toBeTruthy();
    fireEvent.click(
      within(vendorsPanel).getByRole("button", { name: "Show top 5" }),
    );

    // Band 3 — Approval Rules & Policies (clean executive metadata without raw .md / .json filenames)
    expect(
      screen.getByRole("columnheader", { name: "Ledger Invoices" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("columnheader", {
        name: "Finance Emails (Not Executed Spend)",
      }),
    ).toBeTruthy();
    expect(screen.getByText(/requires PO & GRN/)).toBeTruthy();
    expect(
      screen.getByText(
        /Ledger invoices and email mentions are tracked separately/,
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Policies (2)" }));
    expect(
      screen.getByText("Invoice Approval & Accounts Payable Policy"),
    ).toBeTruthy();
    expect(screen.getByText(/Effective Jan 15, 2026/)).toBeTruthy();
    expect(screen.getByText(/Effective Feb 1, 2026/)).toBeTruthy();
    expect(screen.queryByText(/finance_01_invoice_approval\.md/)).toBeNull();
    expect(screen.queryByText(/finance_02_travel_expenses\.md/)).toBeNull();
    expect(
      screen.getByText(/2 Restricted Policies Withheld/),
    ).toBeTruthy();
    expect(
      screen.queryByText(
        /Ledger invoices and email mentions are tracked separately/,
      ),
    ).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Scanned Documents" }));
    expect(screen.getByText("Matched Digital PDFs")).toBeTruthy();
    expect(screen.getByText("Matched to invoice ledger")).toBeTruthy();
    expect(screen.getByText("Isolated Scanned Images")).toBeTruthy();
    expect(screen.getByText("2012–2021 OCR benchmark images")).toBeTruthy();
    expect(screen.queryByText(/invoice_labels\.json/)).toBeNull();
    expect(screen.queryByText(/invoice_labels_51_100\.json/)).toBeNull();
    expect(
      screen.getByText(/excluded from financial totals/),
    ).toBeTruthy();

    // Zero WCAG / ARIA accessibility violations
    const a11y = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11y.violations).toEqual([]);
  }, 15000);

  it("shows Full Ledger indicators ONLY when filtered, enforces Single Vendor guard, and resets cleanly", async () => {
    const bundle = buildFullBundle();
    const { container } = render(
      <FinanceDashboardView
        status="ready"
        bundle={bundle}
        onRetry={vi.fn()}
        onOpenAiDrawer={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Reset Filters" })).toBeNull();
    expect(screen.queryByText("Full Ledger")).toBeNull();

    // 1. Filter by Sector: Logistics & Supply -> Full Ledger badges appear on non-sliced cards
    const sectorSelect = screen.getByLabelText("Sector:");
    fireEvent.change(sectorSelect, {
      target: { value: "Logistics & Supply" },
    });

    expect(screen.getByText("$89.3K")).toBeTruthy();
    expect(
      screen.getByText(
        "5 vendors · All 5 vendors · Within sector · Even-split HHI: 2,000",
      ),
    ).toBeTruthy();

    // Non-sliced cards stay invariant and now surface Full Ledger scope indicators
    expect(screen.getByText("$23.5K")).toBeTruthy();
    expect(
      screen.getByText("22 complete months · Full Ledger"),
    ).toBeTruthy();
    expect(screen.getByText("$156.1K")).toBeTruthy();
    expect(screen.getByText("40 finance emails · Full Ledger")).toBeTruthy();
    expect(screen.getAllByText("Full Ledger").length).toBe(4);

    // 2. Combine with Year 2026 -> Single Vendor guard (2026 + Logistics & Supply)
    const yearGroup = screen.getByRole("group", {
      name: "Filter Finance cube by year",
    });
    fireEvent.click(within(yearGroup).getByRole("button", { name: "2026" }));

    expect(screen.getByText("$16.3K")).toBeTruthy();
    expect(screen.getByText("Single Vendor")).toBeTruthy();
    expect(screen.getByText("1 active vendor in slice")).toBeTruthy();
    expect(screen.queryByText("Concentrated")).toBeNull();
    expect(screen.queryByText("Highly Concentrated")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Jump to Top Vendors" }));
    expect(screen.getByText("Port Said Shipping Agency")).toBeTruthy();

    const a11yFiltered = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11yFiltered.violations).toEqual([]);

    // 3. Reset Filters restores compact baseline & hides Full Ledger noise again
    fireEvent.click(screen.getByRole("button", { name: "Reset Filters" }));
    expect(screen.getByText("$529.2K")).toBeTruthy();
    expect(screen.getByText("Diversified")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset Filters" })).toBeNull();
    expect(screen.queryByText("Full Ledger")).toBeNull();
  }, 15000);

  it("defaults Price Variance Review to 3 rows, expands/collapses dynamically, scopes callouts per tab, and toggles the simulator", async () => {
    const bundle = buildFullBundle();
    const onOpenAiDrawer = vi.fn();

    const { container } = render(
      <FinanceDashboardView
        status="ready"
        bundle={bundle}
        onRetry={vi.fn()}
        onOpenAiDrawer={onOpenAiDrawer}
      />,
    );

    // Defaults to top 3 rows (row 4 INV-2025-001085 is hidden until expanded)
    expect(
      screen.getByRole("heading", { name: "Price Variance Review" }),
    ).toBeTruthy();
    expect(screen.getByText("Item #190")).toBeTruthy();
    expect(screen.queryByText("INV-2025-001085")).toBeNull();
    expect(
      screen.getByText(/Unit-price outliers occur on small quantities/),
    ).toBeTruthy();
    expect(
      screen.getByText("Cross-vendor unit-price outliers: 906 (all qty 1–2)"),
    ).toBeTruthy();
    expect(screen.queryByText(/P95 active-day threshold/)).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Show more (17 more)" }),
    );
    expect(screen.getByText("INV-2025-001085")).toBeTruthy();
    expect(screen.getByText("INV-2025-005221")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.queryByText("INV-2025-001085")).toBeNull();

    // Switch review tabs (Same Item keeps unit-price note; High-Spend Days shows daily active-day note & P95 threshold)
    fireEvent.click(screen.getByRole("tab", { name: "Same Item (896)" }));
    expect(screen.getByText("INV-2026-002918")).toBeTruthy();
    expect(
      screen.getByText(/Unit-price outliers occur on small quantities/),
    ).toBeTruthy();
    expect(screen.queryByText(/P95 active-day threshold/)).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "High-Spend Days (35)" }));
    expect(screen.getByText("2025-06-11")).toBeTruthy();
    expect(screen.getByText("Flagged Spend Days:")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Show more (32 more)" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Active-day mean \$773\.66, P95 \$1,197\.34; 95th-percentile \(P95\) and statistical spike \(Z-Score > 2\.0\) rules flag unusual spend days, not confirmed incidents\./,
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText(/Unit-price outliers occur on small quantities/),
    ).toBeNull();
    expect(
      screen.getByText("P95 active-day threshold: $1,197.34"),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Inspect in Finance AI" }),
    );
    expect(onOpenAiDrawer).toHaveBeenLastCalledWith("finance");

    // Cost Savings Simulator is collapsed by default, then opens and simulates cleanly
    expect(screen.queryByTestId("fin-v13-projected-spend")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open Simulator" }));

    expect(screen.getByTestId("fin-v13-projected-spend").textContent).toBe(
      "$529,182.36",
    );
    expect(screen.getByText("Spend Change vs. Baseline")).toBeTruthy();
    expect(
      screen.getByText(/not subtracted from Projected Invoice Spend\./),
    ).toBeTruthy();
    fireEvent.change(
      screen.getByRole("slider", { name: /Unit Price Change \(%\) slider/i }),
      { target: { value: "-10" } },
    );
    expect(screen.getByTestId("fin-v13-delta-usd").textContent).not.toBe(
      "$0.00",
    );

    const a11yExpanded = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11yExpanded.violations).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Hide Simulator" }));
    expect(screen.queryByTestId("fin-v13-projected-spend")).toBeNull();
  }, 15000);

  it("renders loading skeletons and isolated error state without zero-fill fabrication", () => {
    const onRetry = vi.fn();
    const { container, rerender } = render(
      <FinanceDashboardView
        status="loading"
        bundle={null}
        onRetry={onRetry}
        onOpenAiDrawer={vi.fn()}
      />,
    );

    expect(
      screen.getByLabelText("Loading Finance Department Overview"),
    ).toBeTruthy();
    expect(container.querySelectorAll('[aria-busy="true"]').length).toBe(7);

    const failedBundle: AnalyticsBundle = {
      ...buildFullBundle(),
      finance: {
        status: "error",
        message: "Finance snapshot schema check failed.",
      },
    };

    rerender(
      <FinanceDashboardView
        status="ready"
        bundle={failedBundle}
        onRetry={onRetry}
        onOpenAiDrawer={vi.fn()}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(
      within(alert).getByText("Finance Department Overview Unavailable"),
    ).toBeTruthy();
    expect(
      within(alert).getByText("Finance snapshot schema check failed."),
    ).toBeTruthy();
    expect(screen.queryByText("$0.00")).toBeNull();

    fireEvent.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
