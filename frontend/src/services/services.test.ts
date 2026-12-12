import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appConfig } from "@/lib/config";
import {
  apiClient,
  isForbiddenError,
  normalizeApiError,
  registerForbiddenHandler,
  registerUnauthorizedHandler,
  setAuthTokenGetter,
} from "@/services/api";
import { adaptLoginResponse, loginUser } from "@/services/auth";
import { adaptQueryResponse, submitQuery } from "@/services/chat";
import { adaptAgentResponse, uploadDocument } from "@/services/documents";
import { MOCK_DEMO_CREDENTIALS } from "@/services/mocks";
import {
  ACCESS_LEVELS,
  AccessLevelSchema,
  AgentResponseSchema,
  AuthUserSchema,
  DEPARTMENTS,
  DepartmentSchema,
  LoginRequestSchema,
  USER_ROLES,
  UserRoleSchema,
  formatZodIssues,
} from "@/types/contracts";

const defaultAdapter = apiClient.defaults.adapter;

afterEach(() => {
  apiClient.defaults.adapter = defaultAdapter;
  setAuthTokenGetter(() => null);
  registerUnauthorizedHandler(null);
  registerForbiddenHandler(null);
});

function createFakeJwt(payload: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = btoa(JSON.stringify(payload));
  return `${header}.${body}.signature`;
}

describe("Zod v4 contracts & error normalization", () => {
  it("formats Zod v4 error.issues cleanly", () => {
    const result = LoginRequestSchema.safeParse({ email: "not-an-email", password: "" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(Array.isArray(result.error.issues)).toBe(true);
      const formatted = formatZodIssues(result.error);
      expect(formatted).toContain("email");
      expect(formatted).toContain("password");
    }
  });

  it("validates dynamic ValidationResult boolean keys alongside mandatory needs_review", () => {
    const parsed = AgentResponseSchema.parse({
      document_id: "doc-1",
      document_type: "invoice",
      agent: "finance",
      result: { vendor: "Acme" },
      validation: {
        needs_review: false,
        amount_valid: true,
        totals_match: true,
      },
      confidence: 0.92,
    });
    expect(parsed.validation.needs_review).toBe(false);
    expect(parsed.validation.amount_valid).toBe(true);
  });

  it("normalizes Plan error envelope, CONTRACTS.md error envelope, FastAPI detail, and network errors", () => {
    const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;

    const planErr = new AxiosError(
      "Unsupported",
      "ERR_BAD_REQUEST",
      config,
      {},
      {
        status: 415,
        statusText: "Unsupported Media Type",
        headers: {},
        config,
        data: {
          error: {
            code: "UNSUPPORTED_FILE",
            message: "Only PDF, DOCX, PNG, and JPG files are accepted.",
          },
        },
      },
    );
    expect(normalizeApiError(planErr)).toEqual({
      code: "UNSUPPORTED_FILE",
      message: "Only PDF, DOCX, PNG, and JPG files are accepted.",
      status: 415,
    });

    const contractsErr = new AxiosError(
      "Parse failed",
      "ERR_BAD_REQUEST",
      config,
      {},
      {
        status: 422,
        statusText: "Unprocessable Entity",
        headers: {},
        config,
        data: {
          error_code: "DOCUMENT_PARSE_ERROR",
          message: "OCR failed to extract text.",
        },
      },
    );
    expect(normalizeApiError(contractsErr)).toEqual({
      code: "DOCUMENT_PARSE_ERROR",
      message: "OCR failed to extract text.",
      status: 422,
    });

    const fastApiErr = new AxiosError(
      "Unauthorized",
      "ERR_BAD_REQUEST",
      config,
      {},
      {
        status: 401,
        statusText: "Unauthorized",
        headers: {},
        config,
        data: { detail: "Invalid credentials" },
      },
    );
    expect(normalizeApiError(fastApiErr)).toEqual({
      code: "UNAUTHORIZED",
      message: "Invalid credentials",
      status: 401,
    });

    const networkErr = new AxiosError("Network Error", "ERR_NETWORK", config);
    expect(normalizeApiError(networkErr)).toEqual({
      code: "NETWORK_ERROR",
      message:
        "Unable to reach the Agentica API server. Check your network connection.",
      status: 0,
    });
  });
});

describe("Axios interceptors & service contract adapters", () => {
  it("attaches Bearer token on requests and triggers unauthorizedHandler only on non-login 401 responses", async () => {
    setAuthTokenGetter(() => "jwt-token-abc");
    const onUnauthorized = vi.fn();
    registerUnauthorizedHandler(onUnauthorized);

    let capturedAuthHeader: string | undefined;

    apiClient.defaults.adapter = async (config) => {
      capturedAuthHeader = config.headers.get("Authorization") as string | undefined;
      if (config.url === "/auth/login") {
        throw new AxiosError(
          "Unauthorized",
          "ERR_BAD_REQUEST",
          config,
          {},
          {
            status: 401,
            statusText: "Unauthorized",
            headers: {},
            config,
            data: { detail: "Bad password" },
          },
        );
      }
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

    await expect(
      loginUser(MOCK_DEMO_CREDENTIALS, false),
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      status: 401,
    });
    expect(capturedAuthHeader).toBe("Bearer jwt-token-abc");
    expect(onUnauthorized).toHaveBeenCalledTimes(0);

    await expect(
      submitQuery({ question: "What is the leave policy?" }, false),
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      status: 401,
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("reconciles Plan vs CONTRACTS.md payloads across auth, documents, and chat adapters", async () => {
    // 1. Auth: identity comes ONLY from the server's `user`; JWT payload is never decoded
    const jwt = createFakeJwt({
      sub: "usr-attacker-01",
      email: "forged.admin@agentica.ai",
      role: "admin",
    });
    expect(() =>
      adaptLoginResponse({ access_token: jwt, token_type: "bearer" }),
    ).toThrowError(
      expect.objectContaining({
        code: "INVALID_LOGIN_RESPONSE",
        status: 502,
      }),
    );

    const serverUser = {
      id: "usr-fin-09",
      email: "finance.lead@agentica.ai",
      name: "Finance Lead",
      role: "finance",
      department: "Finance",
    };
    const adaptedAuth = adaptLoginResponse({
      access_token: jwt,
      token_type: "bearer",
      user: serverUser,
    });
    expect(adaptedAuth.user).toEqual(serverUser);

    // 2. TEMPORARY legacy DocumentResult adapter: needs_review derives from appConfig.reviewThreshold
    const below = appConfig.reviewThreshold - 0.05;
    const above = Math.min(1, appConfig.reviewThreshold + 0.05);
    const adaptedDoc = adaptAgentResponse({
      document_id: "doc-legacy-77",
      doc_type: "cv",
      structured_data: { name: "Sara Ali" },
      confidence_score: below,
    });
    expect(adaptedDoc.validation).toEqual({ needs_review: true });
    expect(adaptedDoc.document_type).toBe("cv");
    expect(adaptedDoc.agent).toBe("hr");
    expect(
      adaptAgentResponse({
        document_id: "doc-legacy-78",
        doc_type: "invoice",
        structured_data: {},
        confidence_score: above,
      }).validation.needs_review,
    ).toBe(false);

    // Source-confirmed Plan shape: backend-owned needs_review is NEVER recomputed
    const planShape = adaptAgentResponse({
      document_id: "doc-plan-1",
      document_type: "invoice",
      agent: "finance",
      result: {},
      validation: { needs_review: false },
      confidence: below,
    });
    expect(planShape.validation.needs_review).toBe(false);

    // 3. QueryResponse source_document + numeric chunk_id adapter
    const adaptedQuery = adaptQueryResponse({
      answer: "Policy answer",
      sources: [
        { source_document: "hr/leave.txt", chunk_id: 4, score: 0.88 },
      ],
      domain: "hr",
      confidence: 0.88,
    });
    expect(adaptedQuery.sources).toEqual([
      { doc: "hr/leave.txt", chunk_id: "4", score: 0.88 },
    ]);

    // 4. Mock mode service execution
    const progressSpy = vi.fn();
    const cvFile = new File(["dummy"], "candidate_cv.pdf", {
      type: "application/pdf",
    });
    const mockDoc = await uploadDocument(cvFile, {
      useMock: true,
      onUploadProgress: progressSpy,
    });
    expect(progressSpy).toHaveBeenCalledWith(100);
    expect(mockDoc.agent).toBe("hr");

    const reviewFile = new File(["dummy"], "low_scan_invoice.pdf", {
      type: "application/pdf",
    });
    const reviewDoc = await uploadDocument(reviewFile, { useMock: true });
    expect(reviewDoc.validation.needs_review).toBe(true);
    expect(reviewDoc.confidence).toBeLessThan(0.7);

    const hrChat = await submitQuery(
      { question: "How many annual leave days do employees get?" },
      true,
    );
    expect(hrChat.domain).toBe("hr");
  });

  it("aligns T16 RBAC enums (lowercase UserRole normalization + default employee, AccessLevel, Department) and distinguishes 403 from 401", async () => {
    expect(USER_ROLES).toEqual(["admin", "finance", "hr", "employee"]);
    expect(ACCESS_LEVELS).toEqual(["L1", "L2", "L3", "L4"]);
    expect(DEPARTMENTS).toEqual([
      "finance",
      "hr",
      "legal",
      "support",
      "general",
    ]);

    expect(UserRoleSchema.parse("ADMIN")).toBe("admin");
    expect(UserRoleSchema.parse("  Finance ")).toBe("finance");
    expect(UserRoleSchema.parse(undefined)).toBe("employee");
    expect(UserRoleSchema.safeParse("superadmin").success).toBe(false);
    expect(AccessLevelSchema.parse("L2")).toBe("L2");
    expect(DepartmentSchema.parse("legal")).toBe("legal");

    const defaultedUser = AuthUserSchema.parse({
      id: "usr-emp-1",
      email: "staff@agentica.ai",
      name: "Staff Member",
    });
    expect(defaultedUser.role).toBe("employee");

    const onUnauthorized = vi.fn();
    const onForbidden = vi.fn();
    registerUnauthorizedHandler(onUnauthorized);
    registerForbiddenHandler(onForbidden);

    apiClient.defaults.adapter = async (config) => {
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
            detail: "Role 'employee' cannot access L3 finance records.",
          },
        },
      );
    };

    let caughtError: unknown;
    try {
      await submitQuery({ question: "Show restricted ledger" }, false);
    } catch (err) {
      caughtError = err;
    }

    expect(isForbiddenError(caughtError)).toBe(true);
    expect(caughtError).toEqual({
      code: "FORBIDDEN",
      message: "Role 'employee' cannot access L3 finance records.",
      status: 403,
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(0);
    expect(onForbidden).toHaveBeenCalledTimes(1);
  });
});
