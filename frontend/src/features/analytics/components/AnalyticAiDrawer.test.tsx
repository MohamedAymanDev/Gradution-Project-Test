import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import emailSnapshotRaw from "../../../../public/data/email-analytics.json?raw";
import financeSnapshotRaw from "../../../../public/data/finance-analytics.json?raw";
import hrSnapshotRaw from "../../../../public/data/hr-analytics.json?raw";
import { EmailAnalyticsSchema } from "../schemas/email.schema";
import { FinanceAnalyticsSchema } from "../schemas/finance.schema";
import { HrAnalyticsSchema } from "../schemas/hr.schema";
import { type AnalyticsBundle } from "../services/analyticsLoader";
import { AnalyticAiDrawer } from "./AnalyticAiDrawer";

afterEach(() => {
  cleanup();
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

describe("AnalyticAiDrawer & FinanceWhatIfSimulator", () => {
  it("renders all 11 Phase 1 grounded AI cards, 4 Phase 2 blocked items, filters dynamically, and passes axe", async () => {
    const bundle = buildFullBundle();
    const onFilterChange = vi.fn();

    render(
      <AnalyticAiDrawer
        open={true}
        onOpenChange={vi.fn()}
        departmentFilter="all"
        onDepartmentFilterChange={onFilterChange}
        status="ready"
        bundle={bundle}
        onRetry={vi.fn()}
      />,
    );

    // Filter pill counts match 11 total (3 Finance + 4 Email + 4 HR)
    expect(screen.getByRole("button", { name: /All\s*\(11\)/ })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Finance\s*\(3\)/ }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Email\s*\(4\)/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /HR\s*\(4\)/ })).toBeTruthy();

    // Representative Phase 1 cards across all 3 departments + distinct Partial Readiness badge on HR-A06
    expect(screen.getByText("FIN-A09")).toBeTruthy();
    expect(screen.getByText("FIN-V13")).toBeTruthy();
    expect(screen.getByText("EML-V01")).toBeTruthy();
    expect(screen.getByText("HR-A06")).toBeTruthy();
    expect(screen.getByText("HR-A07")).toBeTruthy();
    expect(screen.getByText("Partial Readiness")).toBeTruthy();
    expect(screen.getAllByText("Ready").length).toBe(10);

    // Phase 2 Blocked AI Catalog (4 items)
    expect(
      screen.getByRole("heading", { name: "Phase 2 Blocked AI Catalog (4)" }),
    ).toBeTruthy();
    expect(screen.getByText("FIN-V01")).toBeTruthy();
    expect(screen.getByText("EML-V06A")).toBeTruthy();
    expect(screen.getByText("EML-V06B")).toBeTruthy();
    expect(screen.getByText("HR-V03")).toBeTruthy();

    // Clicking Finance filter pill notifies parent state handler
    fireEvent.click(screen.getByRole("button", { name: /Finance\s*\(3\)/ }));
    expect(onFilterChange).toHaveBeenCalledWith("finance");

    const a11y = await axe.run(document.body, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11y.violations).toEqual([]);
  });

  it("synchronizes sliders + numeric inputs in FIN-V13, validates bounds, keeps vendor savings independent, and resets cleanly", () => {
    const bundle = buildFullBundle();

    render(
      <AnalyticAiDrawer
        open={true}
        onOpenChange={vi.fn()}
        departmentFilter="finance"
        onDepartmentFilterChange={vi.fn()}
        status="ready"
        bundle={bundle}
        onRetry={vi.fn()}
      />,
    );

    const resetBtn = screen.getByRole("button", {
      name: "Reset to Baseline (0%)",
    });
    expect((resetBtn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("fin-v13-projected-spend").textContent).toBe(
      "$529,182.36",
    );
    expect(screen.getByTestId("fin-v13-delta-usd").textContent).toBe("$0.00");
    expect(screen.getByTestId("fin-v13-vendor-savings").textContent).toBe(
      "$0.00",
    );

    // 1. Change Unit Price slider to +10% -> numeric input & projected spend update synchronously
    const priceSlider = screen.getByRole("slider", {
      name: "Unit Price Change (%) slider",
    }) as HTMLInputElement;
    const priceNumberInput = screen.getByLabelText(
      "Unit Price Change (%)",
    ) as HTMLInputElement;

    fireEvent.change(priceSlider, { target: { value: "10" } });
    expect(priceNumberInput.value).toBe("10");
    // 529,182.36 * 1.10 = 582,100.60 (+52,918.24)
    expect(screen.getByTestId("fin-v13-projected-spend").textContent).toBe(
      "$582,100.60",
    );
    expect(screen.getByTestId("fin-v13-delta-usd").textContent).toBe(
      "+$52,918.24",
    );
    expect((resetBtn as HTMLButtonElement).disabled).toBe(false);

    // 2. Change Top Vendor Discount numeric input to 20% -> slider updates & projectedSpend is NOT reduced by vendor savings
    const discountInputs = screen.getAllByLabelText(
      /Top Vendor Discount %/,
    ) as HTMLInputElement[];
    const discountNumberInput = discountInputs.find(
      (el) => el.type === "number",
    )!;
    const discountSlider = screen.getByRole("slider", {
      name: /Top Vendor Discount % .* slider/,
    }) as HTMLInputElement;

    fireEvent.change(discountNumberInput, { target: { value: "20" } });
    expect(discountSlider.value).toBe("20");
    expect(screen.getByTestId("fin-v13-projected-spend").textContent).toBe(
      "$582,100.60",
    );
    expect(screen.getByTestId("fin-v13-vendor-savings").textContent).not.toBe(
      "$0.00",
    );

    // 3. Out-of-bounds numeric input surfaces inline validation error without NaN crash
    fireEvent.change(priceNumberInput, { target: { value: "85" } });
    expect(screen.getByText("Must be between -50% and 50%.")).toBeTruthy();

    // 4. Reset restores exact baseline identity and clears errors
    fireEvent.click(resetBtn);
    expect(priceNumberInput.value).toBe("0");
    expect(discountNumberInput.value).toBe("0");
    expect(screen.queryByText("Must be between -50% and 50%.")).toBeNull();
    expect(screen.getByTestId("fin-v13-projected-spend").textContent).toBe(
      "$529,182.36",
    );
    expect(screen.getByTestId("fin-v13-delta-usd").textContent).toBe("$0.00");
    expect(screen.getByTestId("fin-v13-vendor-savings").textContent).toBe(
      "$0.00",
    );
    expect((resetBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it("handles partial snapshot failure by updating dynamic counts and marking cross-domain EML-V01 unavailable", () => {
    const full = buildFullBundle();
    const financeFailedBundle: AnalyticsBundle = {
      ...full,
      finance: {
        status: "error",
        message: "Finance analytics snapshot is currently unavailable.",
      },
    };

    render(
      <AnalyticAiDrawer
        open={true}
        onOpenChange={vi.fn()}
        departmentFilter="email"
        onDepartmentFilterChange={vi.fn()}
        status="ready"
        bundle={financeFailedBundle}
        onRetry={vi.fn()}
      />,
    );

    // 8 total cards (0 Finance + 4 Email + 4 HR)
    expect(screen.getByRole("button", { name: /All\s*\(8\)/ })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Finance\s*\(0\)/ }),
    ).toBeTruthy();

    // Partial disclosure banner + EML-V01 Unavailable card
    expect(
      screen.getByText(
        /Phase 1 Analytic AI catalog excludes uninspected department\(s\): finance/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Requires both Finance and Email snapshots to compute the illustrative cross-domain scale ratio.",
      ),
    ).toBeTruthy();
  });
});
