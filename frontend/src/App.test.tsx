import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { AUTH_SESSION_STORAGE_KEY } from "@/context/AuthContext";
import {
  parseApiBaseUrl,
  parseAppConfig,
  warnMockModeOnce,
} from "@/lib/config";
import {
  ICON_SIZE_PX,
  ICON_STROKE_WIDTH,
  ICON_TOKENS,
  LAYOUT_TOKENS,
} from "@/lib/layoutTokens";

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.pushState({}, "", "/");
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.pushState({}, "", "/");
});

describe("App routing, AppShell & accessibility smoke tests", () => {
  it("redirects unauthenticated root to /login with mock indicator hidden when useMock is false", async () => {
    const { container } = render(<App useMock={false} />);

    const heading = await screen.findByRole("heading", {
      level: 1,
      name: "Sign In",
    });
    expect(heading).toBeTruthy();
    expect(window.location.pathname).toBe("/login");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText("Mock data")).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Continue with Demo Account/i }),
    ).toBeNull();

    const results = await axe.run(container, {
      rules: {
        // not computable in jsdom; contrast is verified by exports/validate-tokens.py and browser QA
        "color-contrast": { enabled: false },
      },
    });
    expect(results.violations).toEqual([]);
  });

  it("warns at most once in mock mode and authenticates through AuthContext into AppShell with only Phase 1 routes", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      warnMockModeOnce(false);
      expect(warnSpy).toHaveBeenCalledTimes(0);

      warnMockModeOnce(true);
      warnMockModeOnce(true);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      window.history.pushState({}, "", "/results");
      const { container } = render(<App useMock={true} />);

      await screen.findByRole("heading", { level: 1, name: "Sign In" });
      const statusBadge = screen.getByRole("status");
      expect(statusBadge.textContent).toContain("Mock data");

      const demoButton = screen.getByRole("button", {
        name: /Continue with Demo Account/i,
      });
      fireEvent.click(demoButton);

      // Redirects back to requested protected route (/results) through unified AuthContext flow
      await screen.findByRole("heading", {
        level: 1,
        name: "Processing Results",
      });
      expect(window.location.pathname).toBe("/results");
      expect(
        window.sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY),
      ).toBeTruthy();

      // AppShell exposes EXACTLY the 4 approved Phase 1 items, in order, with approved routes
      const nav = screen.getByRole("navigation", {
        name: "Workspace navigation",
      });
      const navLinks = Array.from(nav.querySelectorAll("a")).map((a) => [
        a.textContent,
        a.getAttribute("href"),
      ]);
      expect(navLinks).toEqual([
        ["Dashboard", "/dashboard"],
        ["Upload", "/upload"],
        ["Results", "/results"],
        ["Chat", "/chat"],
      ]);
      expect(nav.textContent).not.toContain("Documents");
      expect(nav.textContent).not.toContain("Agents");
      expect(nav.textContent).not.toContain("Settings");
      expect(nav.textContent).not.toContain("Governance");

      // Navigate across Phase 1 routes inside AppShell
      fireEvent.click(screen.getByRole("link", { name: "Dashboard" }));
      await screen.findByRole("heading", { level: 1, name: "Dashboard" });

      fireEvent.click(screen.getByRole("link", { name: "Upload" }));
      await screen.findByRole("heading", { level: 1, name: "Upload Document" });
      expect(window.location.pathname).toBe("/upload");

      fireEvent.click(screen.getByRole("link", { name: "Chat" }));
      await screen.findByRole("heading", {
        level: 1,
        name: "AI Chat Assistant",
      });

      // Desktop sidebar collapse toggle updates localStorage
      const collapseBtn = screen.getByRole("button", {
        name: "Collapse sidebar",
      });
      fireEvent.click(collapseBtn);
      expect(window.localStorage.getItem("agentica.sidebar.collapsed")).toBe(
        "true",
      );
      expect(
        screen.getByRole("button", { name: "Expand sidebar" }),
      ).toBeTruthy();

      // Mobile drawer opens and closes on Escape
      fireEvent.click(
        screen.getByRole("button", { name: "Open navigation menu" }),
      );
      expect(
        screen.getByRole("dialog", { name: "Mobile primary navigation" }),
      ).toBeTruthy();
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        expect(
          screen.queryByRole("dialog", { name: "Mobile primary navigation" }),
        ).toBeNull();
      });

      const a11yResults = await axe.run(container, {
        rules: {
          // not computable in jsdom; contrast is verified by exports/validate-tokens.py and browser QA
          "color-contrast": { enabled: false },
        },
      });
      expect(a11yResults.violations).toEqual([]);

      // Sign out clears session and returns to /login
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
      await screen.findByRole("heading", { level: 1, name: "Sign In" });
      expect(window.sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull();
    } finally {
      warnSpy.mockRestore();
    }
  });
});

describe("Centralized runtime configuration (VITE_API_URL & defaults)", () => {
  it("returns production-safe Plan defaults when env is empty", () => {
    expect(parseAppConfig({})).toEqual({
      useMock: false,
      apiBaseUrl: "/api",
      reviewThreshold: 0.7,
      maxUploadMb: 20,
    });
  });

  it("accepts HTTP(S) URLs and root-relative paths while normalizing trailing slashes", () => {
    expect(parseApiBaseUrl("/api")).toBe("/api");
    expect(parseApiBaseUrl("/api/")).toBe("/api");
    expect(parseApiBaseUrl("/")).toBe("/");
    expect(parseApiBaseUrl("http://localhost:8000/")).toBe(
      "http://localhost:8000",
    );
    expect(parseApiBaseUrl("https://agentica.example.com/api/")).toBe(
      "https://agentica.example.com/api",
    );
  });

  it("rejects malformed values without silent coercion or fallback", () => {
    expect(() => parseApiBaseUrl("")).toThrow(/VITE_API_URL/);
    expect(() => parseApiBaseUrl("//host")).toThrow(/VITE_API_URL/);
    expect(() => parseApiBaseUrl("ftp://x")).toThrow(/VITE_API_URL/);
    expect(() => parseApiBaseUrl("relative/no-leading-slash")).toThrow(
      /VITE_API_URL/,
    );
    expect(() => parseAppConfig({ VITE_USE_MOCK: "yes" })).toThrow(
      /VITE_USE_MOCK/,
    );
    expect(() => parseAppConfig({ VITE_REVIEW_THRESHOLD: "1.5" })).toThrow(
      /VITE_REVIEW_THRESHOLD/,
    );
    expect(() => parseAppConfig({ VITE_MAX_UPLOAD_MB: "-5" })).toThrow(
      /VITE_MAX_UPLOAD_MB/,
    );
  });
});

describe("Self-contained layout.* and icon.* token constants", () => {
  it("exports the exact 7 documented unmapped layout.* values and icon.* scales", () => {
    expect(LAYOUT_TOKENS).toEqual({
      sidebarCompactWidth: "240px",
      headerTabletHeight: "60px",
      headerMobileHeight: "56px",
      containerMaxWidth: "1440px",
      controlHeightSm: "32px",
      controlHeightMd: "40px",
      controlHeightLg: "44px",
    });

    expect(ICON_TOKENS).toEqual({
      xs: "14px",
      sm: "16px",
      md: "20px",
      lg: "24px",
      xl: {
        min: "32px",
        max: "40px",
      },
    });

    expect(ICON_SIZE_PX).toEqual({
      xs: 14,
      sm: 16,
      md: 20,
      lg: 24,
      xlMin: 32,
      xlMax: 40,
    });

    expect(ICON_STROKE_WIDTH).toEqual({
      default: 1.75,
      large: 1.5,
    });
  });
});
