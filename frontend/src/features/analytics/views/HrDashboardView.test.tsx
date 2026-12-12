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
import { HrDashboardView } from "./HrDashboardView";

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
            height: 285,
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            bottom: 285,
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

describe("HrDashboardView", () => {
  it("renders executive HR KPIs, amber chart gap series with collapsed companion table, clean request categories, Degrees default tab with 2-line suffixes, zero jargon, and passes axe", async () => {
    const bundle = buildFullBundle();
    const { container } = render(
      <HrDashboardView status="ready" bundle={bundle} onRetry={vi.fn()} />,
    );

    // Accessible sr-only h2 preserved; no duplicate masthead or Ask HR AI button
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "HR Department Overview",
      }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Ask HR AI/i })).toBeNull();

    // Filter bar executive CV source display labels + Skills per CV label
    const cvSourceSelect = screen.getByLabelText("CV Source");
    expect(
      within(cvSourceSelect).getByRole("option", {
        name: "All CV sources",
      }),
    ).toBeTruthy();
    expect(
      within(cvSourceSelect).getByRole("option", {
        name: "International Pool (Synthetic)",
      }),
    ).toBeTruthy();
    expect(
      within(cvSourceSelect).getByRole("option", {
        name: "Egypt Pool (Synthetic)",
      }),
    ).toBeTruthy();
    expect(
      within(cvSourceSelect).getByRole("option", {
        name: "External Real CVs (Public Sample)",
      }),
    ).toBeTruthy();
    expect(screen.getByLabelText("Skills per CV")).toBeTruthy();

    // 4 Executive KPI Cards
    const poolCard = screen
      .getByRole("heading", { name: "Candidate CV Pool" })
      .closest("div.rounded-xl") as HTMLElement;
    expect(within(poolCard).getByText("2,050")).toBeTruthy();
    expect(
      within(poolCard).getByText("5 CV formats · benchmark pool"),
    ).toBeTruthy();
    expect(within(poolCard).getByText("Reference Dataset")).toBeTruthy();

    const readinessCard = screen
      .getByRole("heading", { name: "Screening Readiness" })
      .closest("div.rounded-xl") as HTMLElement;
    expect(within(readinessCard).getByText("97.6%")).toBeTruthy();
    expect(
      within(readinessCard).getByText("2,000 complete · 99.3% field presence"),
    ).toBeTruthy();
    expect(within(readinessCard).getByText("Field Check Only")).toBeTruthy();

    const skillCard = screen
      .getByRole("heading", { name: "Most Common Skill" })
      .closest("div.rounded-xl") as HTMLElement;
    expect(within(skillCard).getByText("Python")).toBeTruthy();
    expect(
      within(skillCard).getByText("912 CVs · 44.5% of benchmark pool"),
    ).toBeTruthy();
    expect(within(skillCard).getByText("Skill Prevalence")).toBeTruthy();

    const inboxCard = screen
      .getByRole("heading", { name: "HR Inbox Requests" })
      .closest("div.rounded-xl") as HTMLElement;
    expect(within(inboxCard).getByText("40")).toBeTruthy();
    expect(
      within(inboxCard).getByText("16 high priority · 40% with attachments"),
    ).toBeTruthy();
    expect(
      within(inboxCard).getByText("Sample Queue · Undated"),
    ).toBeTruthy();

    // Exact technical caveats preserved inside (i) methodology popovers
    fireEvent.click(
      screen.getByRole("button", {
        name: "Candidate CV Pool methodology note",
      }),
    );
    const poolTooltip = screen.getByRole("tooltip");
    expect(poolTooltip.textContent).toContain("2,000 standardized synthetic");
    expect(poolTooltip.textContent).toContain("50 external real Kaggle");
    expect(poolTooltip.textContent).toContain("Privacy safeguard");
    expect(poolTooltip.textContent).toContain("not a live HRIS or ATS");
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Screening Readiness methodology note",
      }),
    );
    const readinessTooltip = screen.getByRole("tooltip");
    expect(readinessTooltip.textContent).toContain("97.56%");
    expect(readinessTooltip.textContent).toContain("99.31%");
    expect(readinessTooltip.textContent).toContain("40/30/20/10");
    expect(readinessTooltip.textContent).toContain(
      "not candidate-to-job match scores",
    );
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Most Common Skill methodology note",
      }),
    );
    const skillTooltip = screen.getByRole("tooltip");
    expect(skillTooltip.textContent).toContain("44.49%");
    expect(skillTooltip.textContent).toContain("462");
    expect(skillTooltip.textContent).toContain("150");
    expect(skillTooltip.textContent).toContain("unchanged after repair");
    fireEvent.keyDown(document, { key: "Escape" });

    // Band 2 Left — CV Readiness by Format, amber/warning incomplete series, and collapsed companion table by default
    const chartCard = screen
      .getByRole("heading", { name: "CV Readiness by Format" })
      .closest("div.rounded-xl") as HTMLElement;
    expect(
      within(chartCard).getAllByText("All Required Fields Present").length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      within(chartCard).getAllByText("Missing Required Fields").length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      within(chartCard).getByText("Weighted Field Presence"),
    ).toBeTruthy();

    // Amber/warning chart token (--ag-color-chart-6 / bg-chart-6), never green/teal (--ag-color-chart-4)
    expect(chartCard.querySelector(".bg-chart-6")).toBeTruthy();
    expect(chartCard.querySelector(".bg-chart-4")).toBeNull();
    expect(chartCard.innerHTML).toContain("var(--ag-color-chart-6)");
    expect(chartCard.innerHTML).not.toContain("var(--ag-color-chart-4)");

    // Companion table collapsed by default
    const dataTableBtn = within(chartCard).getByRole("button", {
      name: "Data table",
    });
    expect(dataTableBtn.getAttribute("aria-expanded")).toBe("false");
    const companionTableEl = within(chartCard).getByRole("table");
    expect(companionTableEl.parentElement?.className).toContain("sr-only");

    // Band 3 Right — Defaults to Degrees tab showing both distinguishing majors via line-clamp-2
    const degreesTab = screen.getByRole("tab", { name: "Degrees" });
    expect(degreesTab.getAttribute("aria-selected")).toBe("true");
    const degreesPanel = screen.getByRole("tabpanel", { name: "Degrees" });
    const aiDegree = within(degreesPanel).getByText(
      "Bachelor of Computer Science and Artificial Intelligence - Major: Artificial Intelligence",
    );
    const fullStackDegree = within(degreesPanel).getByText(
      "Bachelor of Computer Science and Artificial Intelligence - Major: Full Stack",
    );
    expect(aiDegree.className).toContain("line-clamp-2");
    expect(fullStackDegree.className).toContain("line-clamp-2");

    // Clean HR Request Category labels in Band 3 Left Request Mix
    expect(screen.getByText("Senior AI Engineer Applications")).toBeTruthy();
    expect(screen.getByText("Final Offer Approvals")).toBeTruthy();
    expect(screen.getByText("Medical Leave Requests")).toBeTruthy();
    expect(
      screen.getByText("Dental & Vision Benefits Inquiries"),
    ).toBeTruthy();
    expect(screen.getByText("Salary Verification Letters")).toBeTruthy();

    // Zero "Not filtered" badges or Reset button when unfiltered
    expect(screen.queryByText(/Not filtered/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();

    // Zero raw jargon, template placeholders, merged 2,090, or .md filenames
    const fullText = container.textContent ?? "";
    expect(fullText).not.toContain("#XXXX");
    expect(fullText).not.toContain("Nov 25 to Nov 28");
    expect(fullText).not.toContain("hr_02");
    expect(fullText.toLowerCase()).not.toContain("boolean");
    expect(fullText).not.toContain("verification IDs stripped");
    expect(fullText).not.toContain("Fail-Closed Static Ceiling");
    expect(fullText).not.toContain("2,090");
    expect(fullText).not.toContain("2090");
    expect(fullText).not.toMatch(/\.md\b/);
    expect(fullText).not.toContain("1,200");

    // Zero WCAG / ARIA accessibility violations
    const a11y = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11y.violations).toEqual([]);
  }, 15000);

  it("maps CV source display labels to exact selector values, shows 0 / 50 count headline on External Real CVs, omits weighted presence on skill slices, and prevents full-corpus leakage on empty slices", async () => {
    const bundle = buildFullBundle();
    const { container } = render(
      <HrDashboardView status="ready" bundle={bundle} onRetry={vi.fn()} />,
    );

    const cvSourceSelect = screen.getByLabelText(
      "CV Source",
    ) as HTMLSelectElement;
    const skillSelect = screen.getByLabelText(
      "Skills per CV",
    ) as HTMLSelectElement;

    const poolCard = screen
      .getByRole("heading", { name: "Candidate CV Pool" })
      .closest("div.rounded-xl") as HTMLElement;
    const readinessCard = screen
      .getByRole("heading", { name: "Screening Readiness" })
      .closest("div.rounded-xl") as HTMLElement;
    const inboxCard = screen
      .getByRole("heading", { name: "HR Inbox Requests" })
      .closest("div.rounded-xl") as HTMLElement;

    // 1. CV Source filter: External Real CVs (Public Sample) -> exact selector value, 0 / 50 headline, 71.6% weighted field presence, Partial Fields Only
    fireEvent.change(cvSourceSelect, {
      target: { value: "Real Kaggle Cohort (Location Unavailable)" },
    });
    expect(cvSourceSelect.value).toBe(
      "Real Kaggle Cohort (Location Unavailable)",
    );

    expect(within(poolCard).getByText("50")).toBeTruthy();
    expect(within(poolCard).getByText("1 of 5 formats shown")).toBeTruthy();
    expect(within(readinessCard).getByText("0 / 50")).toBeTruthy();
    expect(
      within(readinessCard).getByText("71.6% weighted field presence"),
    ).toBeTruthy();
    expect(
      within(readinessCard).getByText("Partial Fields Only"),
    ).toBeTruthy();

    // Persistent sample-queue cue on HR Inbox Requests alongside view-mapped Not filtered scope badges
    expect(within(inboxCard).getByText("40")).toBeTruthy();
    expect(
      within(inboxCard).getByText("16 high priority · sample queue, undated"),
    ).toBeTruthy();
    expect(
      screen.getAllByText("Not filtered · CV Pool").length,
    ).toBeGreaterThanOrEqual(3);
    expect(
      screen.getAllByText("Not filtered · Sample Queue").length,
    ).toBeGreaterThanOrEqual(2);

    // 2. Skills-per-CV filter (all sources + 11-30): 523 CVs, 95.6% complete, NO weighted field presence on Screening Readiness card
    fireEvent.change(cvSourceSelect, { target: { value: "all" } });
    fireEvent.change(skillSelect, { target: { value: "11-30" } });

    expect(within(poolCard).getByText("523")).toBeTruthy();
    expect(within(readinessCard).getByText("95.6%")).toBeTruthy();
    expect(
      within(readinessCard).getByText("500 / 523 complete"),
    ).toBeTruthy();
    expect(within(readinessCard).getByText("Field Check Only")).toBeTruthy();
    expect(readinessCard.textContent ?? "").not.toContain("99.3%");
    expect(readinessCard.textContent ?? "").not.toContain("99.31%");
    expect(readinessCard.textContent ?? "").not.toContain("71.6%");

    // 3. Empty slice: Egypt Pool (Synthetic) + 1-10 -> 0 CVs, "—" readiness, empty chart state, zero full-corpus leakage on slice cards
    fireEvent.change(cvSourceSelect, {
      target: { value: "Egypt Synthetic Cohort" },
    });
    fireEvent.change(skillSelect, { target: { value: "1-10" } });

    expect(within(poolCard).getByText("0")).toBeTruthy();
    expect(within(poolCard).getByText("No matching CVs")).toBeTruthy();
    expect(poolCard.textContent ?? "").not.toContain("2,050");
    expect(poolCard.textContent ?? "").not.toContain("2,000");

    expect(within(readinessCard).getByText("—")).toBeTruthy();
    expect(within(readinessCard).getByText("No matching CVs")).toBeTruthy();
    expect(within(readinessCard).getByText("No Matches")).toBeTruthy();
    expect(readinessCard.textContent ?? "").not.toContain("2,050");
    expect(readinessCard.textContent ?? "").not.toContain("99.3%");

    expect(
      screen.getByText(
        "No candidate CVs match the selected CV source and skills-per-CV filters.",
      ),
    ).toBeTruthy();

    const emptyText = container.textContent ?? "";
    expect(emptyText).not.toContain("NaN");
    expect(emptyText).not.toContain("null%");

    const a11yEmpty = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11yEmpty.violations).toEqual([]);

    // 4. Reset restores unfiltered baseline cleanly
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(within(poolCard).getByText("2,050")).toBeTruthy();
    expect(within(readinessCard).getByText("97.6%")).toBeTruthy();
    expect(
      within(readinessCard).getByText("2,000 complete · 99.3% field presence"),
    ).toBeTruthy();
    expect(
      within(inboxCard).getByText("16 high priority · 40% with attachments"),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    expect(screen.queryByText(/Not filtered/)).toBeNull();
  }, 15000);

  it("switches across Top Skills (5 -> 20, no parser footnote), Screening Fields (missing-count gaps), Policy Coverage (Policy Level + dynamic scope badge), and Candidate Qualifications (Degrees -> Certifications -> Profile Depth)", () => {
    const bundle = buildFullBundle();
    const { container } = render(
      <HrDashboardView status="ready" bundle={bundle} onRetry={vi.fn()} />,
    );

    // 1. Band 2 Right — Top Skills (5 -> 20, parser footnote omitted from card body) & Screening Fields (actionable missing counts)
    const skillsPanel = screen.getByRole("tabpanel", { name: "Top Skills" });
    expect(within(skillsPanel).getByText("Python")).toBeTruthy();
    expect(within(skillsPanel).getByText("Docker")).toBeTruthy();
    expect(within(skillsPanel).queryByText("Next.js")).toBeNull();
    expect(skillsPanel.textContent ?? "").not.toContain("parenthesis repairs");

    fireEvent.click(
      within(skillsPanel).getByRole("button", { name: "Show all 20" }),
    );
    expect(within(skillsPanel).getByText("Next.js")).toBeTruthy();

    fireEvent.click(
      within(skillsPanel).getByRole("button", { name: "Show fewer" }),
    );
    expect(within(skillsPanel).queryByText("Next.js")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Screening Fields" }));
    expect(
      screen.getByText(
        "Field weights: 40% skills · 30% experience · 20% impact · 10% education/certs.",
      ),
    ).toBeTruthy();
    const fieldsPanel = screen.getByRole("tabpanel", {
      name: "Screening Fields",
    });
    expect(within(fieldsPanel).getAllByRole("listitem").length).toBe(8);
    expect(
      within(fieldsPanel).getByText("Impact Descriptions Present"),
    ).toBeTruthy();
    expect(
      within(fieldsPanel).queryByText("Non-Empty Impact Descriptions"),
    ).toBeNull();
    expect(within(fieldsPanel).getByText("3 missing")).toBeTruthy();
    expect(
      within(fieldsPanel).getAllByText("50 missing").length,
    ).toBeGreaterThanOrEqual(4);
    expect(
      within(fieldsPanel).getByText(
        "Measures CV field presence only — not candidate-to-job match scores.",
      ),
    ).toBeTruthy();

    // 2. Band 3 Left — Policy Coverage (Policy Level column + scannable coverage + dynamic scope badge when filtered)
    fireEvent.change(screen.getByLabelText("Skills per CV"), {
      target: { value: "31-50" },
    });
    const requestsCard = screen
      .getByRole("heading", { name: "HR Requests & Policy Readiness" })
      .closest("div.rounded-xl") as HTMLElement;
    expect(
      within(requestsCard).getByText("Not filtered · Sample Queue"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Policy Coverage" }));
    expect(
      within(requestsCard).getByText("Not filtered · L1–L2 Policies"),
    ).toBeTruthy();
    const policyPanel = screen.getByRole("tabpanel", {
      name: "Policy Coverage",
    });
    expect(
      within(policyPanel).getByRole("columnheader", { name: "HR Policy" }),
    ).toBeTruthy();
    expect(
      within(policyPanel).getByRole("columnheader", { name: "Policy Level" }),
    ).toBeTruthy();
    expect(
      within(policyPanel).getByRole("columnheader", {
        name: "Current Data Coverage",
      }),
    ).toBeTruthy();
    expect(
      within(policyPanel).getByRole("columnheader", {
        name: "Needed for Live Tracking",
      }),
    ).toBeTruthy();
    expect(
      within(policyPanel).getByText("Employee Leave & Attendance Policy"),
    ).toBeTruthy();
    expect(within(policyPanel).getByText("L1")).toBeTruthy();
    expect(within(policyPanel).getByText("L2")).toBeTruthy();
    expect(
      within(policyPanel).getByText("Restricted Policies (2 withheld):"),
    ).toBeTruthy();
    expect(policyPanel.textContent ?? "").not.toMatch(/\.md\b/);

    // 3. Band 3 Right — Degrees (default, 5 -> 15) -> Certifications (5 -> 15) -> Profile Depth (5 executive format labels + Field Presence column)
    const degreesPanel = screen.getByRole("tabpanel", { name: "Degrees" });
    fireEvent.click(
      within(degreesPanel).getByRole("button", { name: "Show all 15" }),
    );
    expect(
      within(degreesPanel).getByText(
        "B.Sc. in Computers and Artificial Intelligence",
      ),
    ).toBeTruthy();
    fireEvent.click(
      within(degreesPanel).getByRole("button", { name: "Show fewer" }),
    );
    expect(
      within(degreesPanel).queryByText(
        "B.Sc. in Computers and Artificial Intelligence",
      ),
    ).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Certifications" }));
    const certsPanel = screen.getByRole("tabpanel", {
      name: "Certifications",
    });
    const firstCert = within(certsPanel).getByText(
      "Cisco Certified Network Associate Training",
    );
    expect(firstCert.className).toContain("line-clamp-2");
    expect(firstCert.getAttribute("title")).toBe(
      "Cisco Certified Network Associate Training",
    );
    fireEvent.click(
      within(certsPanel).getByRole("button", { name: "Show all 15" }),
    );
    expect(
      within(certsPanel).getByText(
        "Neural Networks and Deep Learning - DeepLearning.AI / Coursera, authorized by Andrew Ng, Jun 2026",
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Profile Depth" }));
    const depthPanel = screen.getByRole("tabpanel", { name: "Profile Depth" });
    expect(
      within(depthPanel).getByRole("columnheader", { name: "Field Presence" }),
    ).toBeTruthy();
    for (const label of [
      "Standard Templates",
      "Graduate 2-Page",
      "Dense Tech 2-Page",
      "2-Column Designer",
      "External Real CVs",
    ]) {
      expect(within(depthPanel).getByText(label)).toBeTruthy();
    }
    expect(depthPanel.textContent ?? "").not.toContain("_");

    const fullText = container.textContent ?? "";
    expect(fullText).not.toContain("hr_02");
    expect(fullText).not.toMatch(/\.md\b/);
  });

  it("renders 4 KPI loading skeletons and DepartmentErrorState with onRetry", () => {
    const onRetry = vi.fn();
    const { container, rerender } = render(
      <HrDashboardView status="loading" bundle={null} onRetry={onRetry} />,
    );

    expect(
      screen.getByLabelText("Loading HR Department Overview"),
    ).toBeTruthy();
    expect(container.querySelectorAll('[aria-busy="true"]').length).toBe(7);

    const failedBundle: AnalyticsBundle = {
      ...buildFullBundle(),
      hr: {
        status: "error",
        message: "HR snapshot validation failed.",
      },
    };

    rerender(
      <HrDashboardView
        status="ready"
        bundle={failedBundle}
        onRetry={onRetry}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(
      within(alert).getByText("HR Department Overview Unavailable"),
    ).toBeTruthy();
    expect(
      within(alert).getByText("HR snapshot validation failed."),
    ).toBeTruthy();
    expect(screen.queryByText("0")).toBeNull();

    fireEvent.click(within(alert).getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
