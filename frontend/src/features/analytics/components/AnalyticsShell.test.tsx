import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import axe from "axe-core";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_SESSION_STORAGE_KEY,
  AuthProvider,
} from "@/context/AuthContext";
import { apiClient } from "@/services/api";
import { submitQuery } from "@/services/chat";
import { type UserRole } from "@/types/contracts";
import emailSnapshotRaw from "../../../../public/data/email-analytics.json?raw";
import financeSnapshotRaw from "../../../../public/data/finance-analytics.json?raw";
import hrSnapshotRaw from "../../../../public/data/hr-analytics.json?raw";
import { AnalyticsShell } from "./AnalyticsShell";

const defaultAdapter = apiClient.defaults.adapter;

afterEach(() => {
  cleanup();
  apiClient.defaults.adapter = defaultAdapter;
  window.sessionStorage.clear();
});

function createShellFetch(options?: { failEmailOnce?: boolean }) {
  let emailCalls = 0;
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/finance-analytics.json")) {
      return new Response(financeSnapshotRaw, { status: 200 });
    }
    if (url.endsWith("/email-analytics.json")) {
      emailCalls += 1;
      if (options?.failEmailOnce && emailCalls === 1) {
        return new Response("Gateway Error", { status: 502 });
      }
      return new Response(emailSnapshotRaw, { status: 200 });
    }
    if (url.endsWith("/hr-analytics.json")) {
      return new Response(hrSnapshotRaw, { status: 200 });
    }
    return new Response("Not Found", { status: 404 });
  }) as unknown as typeof fetch;
}

function seedSessionRole(role: UserRole) {
  window.sessionStorage.setItem(
    AUTH_SESSION_STORAGE_KEY,
    JSON.stringify({
      token: `jwt-${role}`,
      user: {
        id: `usr-${role}`,
        email: `${role}@agentica.ai`,
        name: `Test ${role}`,
        role,
      },
    }),
  );
}

function renderShell(fetchFn: typeof fetch) {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <AuthProvider useMock={true}>
        <AnalyticsShell loadOptions={{ baseUrl: "/data", fetchFn }} />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe("AnalyticsShell", () => {
  it("renders Dashboard header, supports keyboard/click tab navigation, opens scoped Analytic AI drawer, and passes axe", async () => {
    const fetchFn = createShellFetch();
    const { container } = renderShell(fetchFn);

    expect(
      screen.getByRole("heading", { level: 1, name: "Dashboard" }),
    ).toBeTruthy();

    // Official workspace background asset mounted independently on /dashboard
    const bgLayer = screen.getByTestId("dashboard-workspace-bg");
    expect(bgLayer.getAttribute("aria-hidden")).toBe("true");
    expect(bgLayer.style.backgroundImage).toContain(
      "/assets/backgrounds/dashboard-bg.webp",
    );
    expect(bgLayer.className).toContain("bg-cover");
    expect(bgLayer.className).toContain("bg-center");
    expect(bgLayer.className).toContain("bg-no-repeat");

    await screen.findByRole("button", { name: "Analytic AI (11)" });

    // Roving keyboard navigation across ARIA tablist
    const execTab = screen.getByRole("tab", { name: "Executive Overview" });
    expect(execTab.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(execTab, { key: "ArrowRight" });
    const finTab = screen.getByRole("tab", { name: "Finance" });
    expect(finTab.getAttribute("aria-selected")).toBe("true");
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "Finance Department Overview",
      }),
    ).toBeTruthy();

    // Header AI trigger opens drawer scoped to active Finance tab
    fireEvent.click(screen.getByRole("button", { name: "Analytic AI (11)" }));
    expect(
      screen.getByRole("dialog", {
        name: "Analytic AI — Grounded Phase 1 Evidence",
      }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: /Finance\s*\(3\)/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    // Escape closes the drawer
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", {
          name: "Analytic AI — Grounded Phase 1 Evidence",
        }),
      ).toBeNull();
    });

    const a11y = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(a11y.violations).toEqual([]);
  });

  it("displays partial snapshot banner when Email fails and recovers cleanly on Retry", async () => {
    const fetchFn = createShellFetch({ failEmailOnce: true });
    renderShell(fetchFn);

    await screen.findByText("Partial Data Availability");
    expect(screen.getByText(/Unable to load Email data/)).toBeTruthy();
    expect(
      screen.getByRole("tab", { name: /Email \(data error\)/ }),
    ).toBeTruthy();

    const retryButtons = screen.getAllByRole("button", {
      name: "Retry Data Load",
    });
    fireEvent.click(retryButtons[0]!);

    await waitFor(() => {
      expect(screen.queryByText("Partial Data Availability")).toBeNull();
    });
    expect(
      screen.getByRole("button", { name: "Analytic AI (11)" }),
    ).toBeTruthy();
  });

  it("applies UX-only RBAC tab visibility per user.role and surfaces inline 403 notice without clearing session", async () => {
    const fetchFn = createShellFetch();

    // 1. finance role -> Executive Overview, Finance, Email visible; HR hidden
    seedSessionRole("finance");
    const { unmount: unmountFin } = renderShell(fetchFn);
    await screen.findByRole("button", { name: "Analytic AI (11)" });
    expect(
      screen.getAllByRole("tab").map((el) => el.textContent),
    ).toEqual(["Executive Overview", "Finance", "Email"]);
    unmountFin();

    // 2. hr role -> Executive Overview, Email, HR visible; Finance hidden
    seedSessionRole("hr");
    const { unmount: unmountHr } = renderShell(fetchFn);
    await screen.findByRole("button", { name: "Analytic AI (11)" });
    expect(
      screen.getAllByRole("tab").map((el) => el.textContent),
    ).toEqual(["Executive Overview", "Email", "HR"]);
    unmountHr();

    // 3. employee role -> Executive Overview only + 403 Forbidden surfaces inline alert while keeping session intact
    seedSessionRole("employee");
    renderShell(fetchFn);
    await screen.findByRole("button", { name: "Analytic AI (11)" });
    expect(
      screen.getAllByRole("tab").map((el) => el.textContent),
    ).toEqual(["Executive Overview"]);

    apiClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      throw new AxiosError(
        "Forbidden",
        "ERR_BAD_REQUEST",
        config,
        {},
        {
          status: 403,
          statusText: "Forbidden",
          headers: {},
          config,
          data: {
            detail: "Insufficient permissions for Finance department query.",
          },
        },
      );
    };

    await submitQuery({ question: "Restricted finance query" }, false).catch(
      () => {},
    );

    expect(await screen.findByText("Insufficient Permissions")).toBeTruthy();
    expect(
      screen.getByText(
        "Insufficient permissions for Finance department query.",
      ),
    ).toBeTruthy();
    // Session remains intact (unlike 401)
    expect(window.sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY)).toContain(
      "usr-employee",
    );
  });
});
