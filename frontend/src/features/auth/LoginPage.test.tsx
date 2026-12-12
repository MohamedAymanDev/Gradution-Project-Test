import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import axe from "axe-core";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext, type AuthContextValue } from "@/context/auth-context";
import { LoginPage } from "@/features/auth/LoginPage";
import { NeuralBrainCanvas } from "@/features/auth/NeuralBrainCanvas";
import {
  isSafeRedirect,
  LOGIN_ERROR_MESSAGES,
  mapLoginErrorToMessage,
  resolveRedirectTarget,
} from "@/features/auth/loginHelpers";
import { MOCK_DEMO_CREDENTIALS, MOCK_DEMO_USER } from "@/services/mocks";
import type { AuthUser, LoginRequest } from "@/types/contracts";

function LocationProbe({ label }: { readonly label: string }) {
  const location = useLocation();
  return (
    <div data-testid="routed-destination">
      <h1>{label}</h1>
      <span>{location.pathname}</span>
    </div>
  );
}

interface RenderLoginOptions {
  readonly useMock?: boolean;
  readonly initialEntry?: string | { pathname: string; state?: unknown };
  readonly loginImpl?: (credentials: LoginRequest) => Promise<AuthUser>;
  readonly isAuthenticated?: boolean;
  readonly isSubmitting?: boolean;
}

function renderLoginWithRouter({
  useMock = false,
  initialEntry = "/login",
  loginImpl = vi.fn().mockResolvedValue(MOCK_DEMO_USER),
  isAuthenticated = false,
  isSubmitting = false,
}: RenderLoginOptions = {}) {
  const loginMock = vi.fn(loginImpl);
  const authValue: AuthContextValue = {
    user: isAuthenticated ? MOCK_DEMO_USER : null,
    token: isAuthenticated ? "session-token" : null,
    isAuthenticated,
    isSubmitting,
    login: loginMock,
    logout: vi.fn(),
  };

  const utils = render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider value={authValue}>
        <Routes>
          <Route path="/login" element={<LoginPage useMock={useMock} />} />
          <Route
            path="/dashboard"
            element={<LocationProbe label="Dashboard View" />}
          />
          <Route
            path="/upload"
            element={<LocationProbe label="Upload View" />}
          />
          <Route
            path="/results"
            element={<LocationProbe label="Results View" />}
          />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );

  return {
    ...utils,
    loginMock,
  };
}

function mockMatchMedia(options: {
  readonly isDesktop: boolean;
  readonly prefersReducedMotion: boolean;
}) {
  return vi.fn().mockImplementation((query: string) => ({
    matches:
      query === "(min-width: 1024px)"
        ? options.isDesktop
        : query === "(prefers-reduced-motion: reduce)"
          ? options.prefersReducedMotion
          : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("LoginPage — structure, branding, and prohibited UI", () => {
  it("renders exact Sign In heading, official logo-full lockup, reference editorial copy, 44px controls, skip link, and no prohibited auth controls", () => {
    const { container } = renderLoginWithRouter({ useMock: false });

    const heading = screen.getByRole("heading", { level: 1, name: "Sign In" });
    expect(heading).toBeTruthy();

    const skipLink = screen.getByRole("link", { name: "Skip to main content" });
    expect(skipLink.getAttribute("href")).toBe("#main-content");

    const main = container.querySelector("main#main-content");
    expect(main).toBeTruthy();
    expect(main?.getAttribute("tabindex")).toBe("-1");

    const logo = screen.getByAltText("Agentica") as HTMLImageElement;
    expect(logo.getAttribute("src")).toBe("/assets/logos/logo-full.png");
    expect(
      screen.getByText("Multi-Agent AI Enterprise Platform"),
    ).toBeTruthy();
    expect(screen.getByText(/Smarter Agents\./i)).toBeTruthy();
    expect(screen.getByText("Possibilities.")).toBeTruthy();
    expect(
      screen.getByText(
        "Autonomous multi-agent intelligence for enterprise operations.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Authenticated workspace access · Role-enforced session security/i,
      ),
    ).toBeTruthy();

    const emailInput = screen.getByLabelText(/Email address/i);
    const passwordInput = screen.getByLabelText(/^Password/i);
    expect(emailInput.className).toContain("h-11");
    expect(passwordInput.className).toContain("h-11");
    expect(emailInput.getAttribute("autocomplete")).toBe("email");
    expect(passwordInput.getAttribute("autocomplete")).toBe("current-password");

    const submitButton = screen.getByRole("button", { name: "Sign In" });
    expect(submitButton.className).toContain("rounded-md");

    // Prohibited unapproved authentication UI must never appear
    expect(screen.queryByText(/Forgot password/i)).toBeNull();
    expect(screen.queryByText(/Remember me/i)).toBeNull();
    expect(screen.queryByText(/Sign up|Register|Create account/i)).toBeNull();
    expect(screen.queryByText(/Continue with Google|SSO/i)).toBeNull();
  });

  it("falls back silently to solid token surfaces when the background image fails to load", () => {
    const { container } = renderLoginWithRouter({ useMock: false });

    const bgImg = container.querySelector(
      'img[src="/assets/backgrounds/login-bg.jpg"]',
    );
    expect(bgImg).toBeTruthy();

    fireEvent.error(bgImg!);

    expect(
      container.querySelector(
        'img[src="/assets/backgrounds/login-bg.jpg"]',
      ),
    ).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByRole("heading", { level: 1, name: "Sign In" }),
    ).toBeTruthy();
  });

  it("suppresses the 3D Neural Brain below 1024px, under prefers-reduced-motion, and falls back silently without getContext warnings when WebGL is unavailable", async () => {
    const errorSpy = vi.spyOn(console, "error");
    const warnSpy = vi.spyOn(console, "warn");
    const originalMatchMedia = window.matchMedia;

    try {
      // 1. Mobile / tablet (< 1024px): NeuralBrainCanvas never mounts
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: mockMatchMedia({ isDesktop: false, prefersReducedMotion: false }),
      });
      const mobileRender = renderLoginWithRouter({ useMock: false });
      expect(
        mobileRender.container.querySelector("canvas"),
      ).toBeNull();
      mobileRender.unmount();

      // 2. Desktop with prefers-reduced-motion: reduce -> NeuralBrainCanvas never mounts
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: mockMatchMedia({ isDesktop: true, prefersReducedMotion: true }),
      });
      const reducedMotionRender = renderLoginWithRouter({ useMock: false });
      expect(
        reducedMotionRender.container.querySelector("canvas"),
      ).toBeNull();
      reducedMotionRender.unmount();

      // 3. Desktop without WebGL (jsdom): pre-check falls back cleanly with zero getContext warnings
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: mockMatchMedia({ isDesktop: true, prefersReducedMotion: false }),
      });
      const desktopRender = renderLoginWithRouter({ useMock: false });
      await waitFor(() => {
        expect(
          screen.getByRole("heading", { level: 1, name: "Sign In" }),
        ).toBeTruthy();
      });
      expect(desktopRender.container.querySelector("canvas")).toBeNull();
      desktopRender.unmount();

      const directBrain = render(<NeuralBrainCanvas isInputFocused={true} />);
      expect(directBrain.container.querySelector("canvas")).toBeNull();
      directBrain.unmount();

      const combinedLogs = [
        ...errorSpy.mock.calls.flat().map(String),
        ...warnSpy.mock.calls.flat().map(String),
      ].join("\n");
      expect(combinedLogs).not.toContain("getContext");
    } finally {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });
});

describe("LoginPage — form validation and timing (onBlur + onChange)", () => {
  it("validates required email, invalid email format, and required password with onBlur trigger and onChange re-validation", async () => {
    const { loginMock } = renderLoginWithRouter({ useMock: false });

    const emailInput = screen.getByLabelText(/Email address/i);
    const passwordInput = screen.getByLabelText(/^Password/i);

    // Pre-submit: typing without blurring does not prematurely display an error (mode: "onBlur")
    fireEvent.change(emailInput, { target: { value: "invalid-email" } });
    expect(screen.queryByText("Enter a valid email address.")).toBeNull();

    // Pre-submit: blurring triggers invalid email message and accessible ARIA attributes
    fireEvent.blur(emailInput);
    const invalidEmailMsg = await screen.findByText(
      "Enter a valid email address.",
    );
    expect(invalidEmailMsg.closest("p")?.id).toBe("login-email-error");
    expect(emailInput.getAttribute("aria-invalid")).toBe("true");
    expect(emailInput.getAttribute("aria-describedby")).toContain(
      "login-email-error",
    );

    // Clearing email and blurring shows required email error
    fireEvent.change(emailInput, { target: { value: "   " } });
    fireEvent.blur(emailInput);
    expect(await screen.findByText("Email is required.")).toBeTruthy();

    // Empty password blur shows required password error
    fireEvent.blur(passwordInput);
    const passwordError = await screen.findByText("Password is required.");
    expect(passwordError.closest("p")?.id).toBe("login-password-error");
    expect(passwordInput.getAttribute("aria-invalid")).toBe("true");
    expect(passwordInput.getAttribute("aria-describedby")).toContain(
      "login-password-error",
    );

    // Submitting invalid form is blocked and activates reValidateMode: "onChange"
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await waitFor(() => {
      expect(loginMock).not.toHaveBeenCalled();
    });

    // Post-submit (reValidateMode: "onChange"): typing updates/clears errors immediately without another blur
    fireEvent.change(emailInput, { target: { value: "not-valid" } });
    expect(
      await screen.findByText("Enter a valid email address."),
    ).toBeTruthy();

    fireEvent.change(emailInput, {
      target: { value: "maisoun.ebrahim@agentica.ai" },
    });
    await waitFor(() => {
      expect(screen.queryByText("Email is required.")).toBeNull();
      expect(screen.queryByText("Enter a valid email address.")).toBeNull();
      expect(emailInput.getAttribute("aria-invalid")).toBeNull();
    });
  });

  it("toggles password visibility accessibly without submitting the form", () => {
    const { loginMock } = renderLoginWithRouter({ useMock: false });

    const passwordInput = screen.getByLabelText(
      /^Password/i,
    ) as HTMLInputElement;
    expect(passwordInput.type).toBe("password");

    const toggleBtn = screen.getByRole("button", { name: "Show password" });
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggleBtn);
    expect(passwordInput.type).toBe("text");
    const hideBtn = screen.getByRole("button", { name: "Hide password" });
    expect(hideBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(hideBtn);
    expect(passwordInput.type).toBe("password");
    expect(loginMock).not.toHaveBeenCalled();
  });
});

describe("LoginPage — authentication flow & redirect security", () => {
  it("trims email before submitting through AuthContext.login and defaults redirect to /dashboard", async () => {
    const { loginMock } = renderLoginWithRouter({ useMock: false });

    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "  maisoun.ebrahim@agentica.ai  " },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: "enterprise-secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

    await screen.findByRole("heading", { level: 1, name: "Dashboard View" });
    expect(loginMock).toHaveBeenCalledTimes(1);
    expect(loginMock).toHaveBeenCalledWith({
      email: "maisoun.ebrahim@agentica.ai",
      password: "enterprise-secret",
    });
  });

  it("redirects to a valid internal protected route preserved in location.state.from", async () => {
    renderLoginWithRouter({
      useMock: false,
      initialEntry: { pathname: "/login", state: { from: "/upload" } },
    });

    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: "maisoun.ebrahim@agentica.ai" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: "enterprise-secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

    await screen.findByRole("heading", { level: 1, name: "Upload View" });
  });

  it.each([
    ["protocol-relative URL", "//evil.com"],
    ["absolute HTTPS URL", "https://evil.com/dashboard"],
    ["absolute HTTP URL", "http://evil.com"],
    ["javascript scheme", "javascript:alert(1)"],
    ["login self-redirect", "/login"],
    ["login query self-redirect", "/login?from=/results"],
    ["backslash-prefixed path", "\\evil.com"],
    ["slash-backslash open redirect", "/\\evil.com"],
  ])(
    "rejects unsafe redirect (%s: %s) and falls back safely to /dashboard",
    async (_caseLabel, unsafeFrom) => {
      expect(isSafeRedirect(unsafeFrom)).toBe(false);
      expect(resolveRedirectTarget({ from: unsafeFrom })).toBe("/dashboard");

      renderLoginWithRouter({
        useMock: true,
        initialEntry: { pathname: "/login", state: { from: unsafeFrom } },
      });

      fireEvent.click(
        screen.getByRole("button", { name: "Continue with Demo Account" }),
      );

      await screen.findByRole("heading", { level: 1, name: "Dashboard View" });
    },
  );
});

describe("LoginPage — safe user-facing error mapping & duplicate submit prevention", () => {
  it.each([
    [
      "HTTP 400",
      {
        code: "BAD_REQUEST",
        message: "Raw backend detail: email lookup failed",
        status: 400,
      },
      LOGIN_ERROR_MESSAGES.INVALID_CREDENTIALS,
    ],
    [
      "HTTP 401",
      {
        code: "UNAUTHORIZED",
        message: "User maisoun@agentica.ai does not exist in users table",
        status: 401,
      },
      LOGIN_ERROR_MESSAGES.INVALID_CREDENTIALS,
    ],
    [
      "HTTP 403",
      {
        code: "FORBIDDEN",
        message: "Account locked for tenant 9",
        status: 403,
      },
      LOGIN_ERROR_MESSAGES.INVALID_CREDENTIALS,
    ],
    [
      "Network failure",
      {
        code: "NETWORK_ERROR",
        message: "connect ECONNREFUSED 127.0.0.1:8000",
        status: 0,
      },
      LOGIN_ERROR_MESSAGES.NETWORK_FAILURE,
    ],
    [
      "HTTP 500+",
      {
        code: "INTERNAL_SERVER_ERROR",
        message: "sqlalchemy.exc.OperationalError: database offline",
        status: 503,
      },
      LOGIN_ERROR_MESSAGES.SERVER_ERROR,
    ],
    [
      "Unexpected error",
      {
        code: "UNKNOWN_ERROR",
        message: "Unexpected internal exception trace",
        status: 0,
      },
      LOGIN_ERROR_MESSAGES.UNEXPECTED_ERROR,
    ],
  ])(
    "maps %s to stable safe copy without leaking raw backend messages",
    async (_label, simulatedError, expectedCopy) => {
      expect(mapLoginErrorToMessage(simulatedError)).toBe(expectedCopy);

      const { loginMock } = renderLoginWithRouter({
        useMock: false,
        loginImpl: vi.fn().mockRejectedValue(simulatedError),
      });

      fireEvent.change(screen.getByLabelText(/Email address/i), {
        target: { value: "maisoun.ebrahim@agentica.ai" },
      });
      fireEvent.change(screen.getByLabelText(/^Password/i), {
        target: { value: "wrong-password" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain(expectedCopy);
      expect(alert.textContent).not.toContain(simulatedError.message);
      expect(loginMock).toHaveBeenCalledTimes(1);
    },
  );

  it("displays loading state and prevents duplicate submissions while authentication is in flight", async () => {
    let resolveLogin!: (user: AuthUser) => void;
    const deferredLogin = new Promise<AuthUser>((resolve) => {
      resolveLogin = resolve;
    });
    const loginSpy = vi.fn(() => deferredLogin);

    renderLoginWithRouter({
      useMock: false,
      loginImpl: loginSpy,
    });

    const emailInput = screen.getByLabelText(
      /Email address/i,
    ) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(
      /^Password/i,
    ) as HTMLInputElement;
    const submitBtn = screen.getByRole("button", {
      name: "Sign In",
    }) as HTMLButtonElement;

    fireEvent.change(emailInput, {
      target: { value: "maisoun.ebrahim@agentica.ai" },
    });
    fireEvent.change(passwordInput, {
      target: { value: "secret-pass" },
    });

    const form = submitBtn.closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => {
      expect(loginSpy).toHaveBeenCalledTimes(1);
      expect(submitBtn.disabled).toBe(true);
      expect(submitBtn.getAttribute("aria-busy")).toBe("true");
      expect(emailInput.disabled).toBe(true);
      expect(passwordInput.disabled).toBe(true);
    });

    resolveLogin(MOCK_DEMO_USER);
    await screen.findByRole("heading", { level: 1, name: "Dashboard View" });
  });
});

describe("LoginPage — mock mode, real mode, and WCAG accessibility", () => {
  it("hides all mock indicators in real mode and passes axe checks", async () => {
    const { container } = renderLoginWithRouter({ useMock: false });

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText("Mock data")).toBeNull();
    expect(screen.queryByText(/Development mock mode active/i)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Continue with Demo Account" }),
    ).toBeNull();

    const results = await axe.run(container, {
      rules: {
        "color-contrast": { enabled: false },
      },
    });
    expect(results.violations).toEqual([]);
  });

  it("keeps Mock data as the sole role='status' element in mock mode (even with validation & auth errors) and authenticates with MOCK_DEMO_CREDENTIALS", async () => {
    const loginSpy = vi
      .fn<(credentials: LoginRequest) => Promise<AuthUser>>()
      .mockRejectedValueOnce({
        code: "UNAUTHORIZED",
        message: "Simulated failure",
        status: 401,
      })
      .mockResolvedValueOnce(MOCK_DEMO_USER);

    const { container } = renderLoginWithRouter({
      useMock: true,
      loginImpl: loginSpy,
    });

    // Trigger field validation error + auth error banner in mock mode
    const emailInput = screen.getByLabelText(/Email address/i);
    fireEvent.blur(emailInput);
    await screen.findByText("Email is required.");

    const demoBtn = screen.getByRole("button", {
      name: "Continue with Demo Account",
    });
    fireEvent.click(demoBtn);
    await screen.findByRole("alert");

    // Mock data badge MUST remain the ONLY element with role="status"
    const statusRegions = screen.getAllByRole("status");
    expect(statusRegions).toHaveLength(1);
    expect(statusRegions[0]?.textContent).toContain("Mock data");
    expect(screen.getByText(/Development mock mode active/i)).toBeTruthy();

    const a11yResults = await axe.run(container, {
      rules: {
        "color-contrast": { enabled: false },
      },
    });
    expect(a11yResults.violations).toEqual([]);

    // Second click succeeds and passes exact MOCK_DEMO_CREDENTIALS
    fireEvent.click(demoBtn);
    await screen.findByRole("heading", { level: 1, name: "Dashboard View" });
    expect(loginSpy).toHaveBeenLastCalledWith(MOCK_DEMO_CREDENTIALS);
  });
});
