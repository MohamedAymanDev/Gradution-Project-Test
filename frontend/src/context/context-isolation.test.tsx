import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_SESSION_STORAGE_KEY, AuthProvider } from "@/context/AuthContext";
import { useAuth } from "@/context/auth-context";
import {
  RESULT_SESSION_STORAGE_KEY,
  ResultProvider,
} from "@/context/ResultContext";
import { useResult } from "@/context/result-context";
import { apiClient } from "@/services/api";
import { submitQuery } from "@/services/chat";
import {
  MOCK_DEMO_CREDENTIALS,
  MOCK_HR_CV_RESPONSE,
  MOCK_INVOICE_HIGH_CONFIDENCE,
} from "@/services/mocks";

const defaultAdapter = apiClient.defaults.adapter;

function ContextHarness() {
  const { user, isAuthenticated, login, logout } = useAuth();
  const { latestResult, previewUrl, setLatestResult } = useResult();

  return (
    <div>
      <div data-testid="auth-state">
        {isAuthenticated && user ? `${user.id}:${user.email}` : "anonymous"}
      </div>
      <div data-testid="result-doc">
        {latestResult ? latestResult.document_id : "none"}
      </div>
      <div data-testid="preview-url">{previewUrl ?? "no-preview"}</div>

      <button
        type="button"
        onClick={() => void login(MOCK_DEMO_CREDENTIALS)}
      >
        Login User A
      </button>
      <button
        type="button"
        onClick={() =>
          void login({
            email: "finance.analyst@agentica.ai",
            password: "demo-phase1-password",
          })
        }
      >
        Login User B
      </button>
      <button
        type="button"
        onClick={() =>
          setLatestResult(
            MOCK_INVOICE_HIGH_CONFIDENCE,
            new File(["invoice-a"], "invoice-a.pdf", {
              type: "application/pdf",
            }),
          )
        }
      >
        Store Invoice Result
      </button>
      <button
        type="button"
        onClick={() =>
          setLatestResult(
            MOCK_HR_CV_RESPONSE,
            new File(["cv-b"], "cv-b.pdf", { type: "application/pdf" }),
          )
        }
      >
        Replace With CV Result
      </button>
      <button
        type="button"
        onClick={() => {
          void submitQuery({ question: "Trigger 401" }, false).catch(() => {});
        }}
      >
        Trigger Protected 401
      </button>
      <button type="button" onClick={logout}>
        Logout
      </button>
    </div>
  );
}

// Force mock login inside loginUser by mocking config.useMock for AuthContext.login calls
vi.mock("@/lib/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/config")>();
  return {
    ...actual,
    appConfig: {
      ...actual.appConfig,
      useMock: true,
    },
  };
});

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  apiClient.defaults.adapter = defaultAdapter;
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("AuthContext & ResultContext user-scoped isolation and preview URL cleanup", () => {
  it("hydrates same-user result across remount, revokes replaced object URLs, and purges result + preview URL on logout and user switch", async () => {
    let urlSeq = 0;
    const createUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation(() => `blob:agentica-test-${++urlSeq}`);
    const revokeUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});

    const { unmount } = render(
      <MemoryRouter initialEntries={["/workspace"]}>
        <AuthProvider>
          <ResultProvider>
            <Routes>
              <Route path="/workspace" element={<ContextHarness />} />
              <Route path="/login" element={<ContextHarness />} />
            </Routes>
          </ResultProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    // 1. Sign in as User A and store a result with a preview File
    fireEvent.click(screen.getByRole("button", { name: "Login User A" }));
    await waitFor(() => {
      expect(screen.getByTestId("auth-state").textContent).toContain(
        "usr-p5-maisoun-001",
      );
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Store Invoice Result" }),
    );
    expect(screen.getByTestId("result-doc").textContent).toBe(
      MOCK_INVOICE_HIGH_CONFIDENCE.document_id,
    );
    expect(screen.getByTestId("preview-url").textContent).toBe(
      "blob:agentica-test-1",
    );
    expect(createUrlSpy).toHaveBeenCalledTimes(1);

    // 2. Replacing the result revokes the previous object URL
    fireEvent.click(
      screen.getByRole("button", { name: "Replace With CV Result" }),
    );
    expect(revokeUrlSpy).toHaveBeenCalledWith("blob:agentica-test-1");
    expect(screen.getByTestId("result-doc").textContent).toBe(
      MOCK_HR_CV_RESPONSE.document_id,
    );
    expect(screen.getByTestId("preview-url").textContent).toBe(
      "blob:agentica-test-2",
    );

    // 3. Unmount revokes active preview URL while preserving sessionStorage for page refresh
    unmount();
    expect(revokeUrlSpy).toHaveBeenCalledWith("blob:agentica-test-2");
    expect(
      window.sessionStorage.getItem(RESULT_SESSION_STORAGE_KEY),
    ).toContain("usr-p5-maisoun-001");

    // 4. Remounting with same authenticated User A hydrates persisted result
    render(
      <MemoryRouter initialEntries={["/workspace"]}>
        <AuthProvider>
          <ResultProvider>
            <Routes>
              <Route path="/workspace" element={<ContextHarness />} />
              <Route path="/login" element={<ContextHarness />} />
            </Routes>
          </ResultProvider>
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId("result-doc").textContent).toBe(
      MOCK_HR_CV_RESPONSE.document_id,
    );

    // Store a fresh preview URL, then switch directly to User B -> User A's result & preview URL MUST be purged!
    fireEvent.click(
      screen.getByRole("button", { name: "Store Invoice Result" }),
    );
    expect(screen.getByTestId("preview-url").textContent).toBe(
      "blob:agentica-test-3",
    );

    fireEvent.click(screen.getByRole("button", { name: "Login User B" }));
    await waitFor(() => {
      expect(screen.getByTestId("auth-state").textContent).toContain(
        "finance.analyst@agentica.ai",
      );
    });
    expect(screen.getByTestId("result-doc").textContent).toBe("none");
    expect(screen.getByTestId("preview-url").textContent).toBe("no-preview");
    expect(revokeUrlSpy).toHaveBeenCalledWith("blob:agentica-test-3");
    expect(window.sessionStorage.getItem(RESULT_SESSION_STORAGE_KEY)).toBeNull();

    // 5. Store result for User B, then Logout -> purges both auth and result storage + revokes preview URL
    fireEvent.click(
      screen.getByRole("button", { name: "Store Invoice Result" }),
    );
    expect(screen.getByTestId("preview-url").textContent).toBe(
      "blob:agentica-test-4",
    );

    fireEvent.click(screen.getByRole("button", { name: "Logout" }));
    expect(screen.getByTestId("auth-state").textContent).toBe("anonymous");
    expect(screen.getByTestId("result-doc").textContent).toBe("none");
    expect(screen.getByTestId("preview-url").textContent).toBe("no-preview");
    expect(revokeUrlSpy).toHaveBeenCalledWith("blob:agentica-test-4");
    expect(window.sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(RESULT_SESSION_STORAGE_KEY)).toBeNull();
  });

  it("clears AuthContext and ResultContext on 401 unauthorized response from a protected API endpoint", async () => {
    apiClient.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      throw new AxiosError(
        "Expired",
        "ERR_BAD_REQUEST",
        config,
        {},
        {
          status: 401,
          statusText: "Unauthorized",
          headers: {},
          config,
          data: { detail: "Token expired" },
        },
      );
    };

    render(
      <MemoryRouter initialEntries={["/workspace"]}>
        <AuthProvider>
          <ResultProvider>
            <Routes>
              <Route path="/workspace" element={<ContextHarness />} />
              <Route path="/login" element={<div data-testid="login-page">Redirected to Login</div>} />
            </Routes>
          </ResultProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Login User A" }));
    await waitFor(() => {
      expect(screen.getByTestId("auth-state").textContent).toContain(
        "usr-p5-maisoun-001",
      );
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Store Invoice Result" }),
    );
    expect(screen.getByTestId("result-doc").textContent).toBe(
      MOCK_INVOICE_HIGH_CONFIDENCE.document_id,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Trigger Protected 401" }),
    );

    await screen.findByTestId("login-page");
    expect(window.sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(RESULT_SESSION_STORAGE_KEY)).toBeNull();
  });
});
