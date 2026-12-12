import {
  AgentResponseSchema,
  LoginResponseSchema,
  QueryResponseSchema,
  type AgentResponse,
  type AuthUser,
  type LoginRequest,
  type LoginResponse,
  type QueryRequest,
  type QueryResponse,
  type UserRole,
} from "@/types/contracts";

/**
 * Schema-validated development mock fixtures (`VITE_USE_MOCK=true` ONLY).
 * Never invoked when `appConfig.useMock === false`.
 */

export const MOCK_DEMO_CREDENTIALS: LoginRequest = {
  email: "maisoun.ebrahim@agentica.ai",
  password: "demo-phase1-password",
};

export const MOCK_DEMO_USER: AuthUser = {
  id: "usr-p5-maisoun-001",
  email: "maisoun.ebrahim@agentica.ai",
  name: "Maisoun Ebrahim",
  role: "admin",
  department: "Enterprise Operations",
};

export const MOCK_INVOICE_HIGH_CONFIDENCE: AgentResponse =
  AgentResponseSchema.parse({
    document_id: "doc-inv-2026-1042",
    document_type: "invoice",
    agent: "finance",
    result: {
      invoice_number: "INV-2026-1042",
      vendor: "Mediterranean Foods Co.",
      date: "2026-11-18",
      amount: 12450.0,
      currency: "USD",
    },
    validation: {
      amount_valid: true,
      date_valid: true,
      vendor_present: true,
      invoice_number_present: true,
      totals_match: true,
      needs_review: false,
    },
    confidence: 0.94,
  });

export const MOCK_INVOICE_NEEDS_REVIEW: AgentResponse =
  AgentResponseSchema.parse({
    document_id: "doc-inv-2026-0891",
    document_type: "invoice",
    agent: "finance",
    result: {
      invoice_number: "INV-2026-0891",
      vendor: "",
      date: "2026-11-15",
      amount: 48200.0,
      currency: "USD",
    },
    validation: {
      amount_valid: true,
      date_valid: true,
      vendor_present: false,
      invoice_number_present: true,
      totals_match: false,
      needs_review: true,
    },
    confidence: 0.62,
  });

export const MOCK_HR_CV_RESPONSE: AgentResponse = AgentResponseSchema.parse({
  document_id: "doc-cv-2026-0315",
  document_type: "resume",
  agent: "hr",
  result: {
    name: "Ahmed Hassan",
    skills: ["Python", "TypeScript", "LangGraph", "SQL", "FastAPI"],
    experience: [
      {
        title: "Senior AI Engineer",
        company: "Nile Enterprise Systems",
        duration: "2023 - Present",
      },
    ],
    education: [
      {
        degree: "B.Sc. in Computer Science",
        institution: "Cairo University",
        date: "2022",
      },
    ],
    match_score: 88,
  },
  validation: {
    needs_review: false,
  },
  confidence: 0.91,
});

export const MOCK_RAG_QUERY_RESPONSE: QueryResponse =
  QueryResponseSchema.parse({
    answer:
      "Supplier invoices exceeding $500.00 require three-way matching (Approved PO, Goods Receipt Note, and Vendor Tax Invoice). Invoices from $10,000.01 to $50,000.00 require Director of Finance approval within 3 business days.",
    sources: [
      {
        doc: "finance/finance_01_invoice_approval.txt",
        chunk_id: "c02",
        score: 0.91,
      },
      {
        doc: "finance/finance_02_travel_expenses.txt",
        chunk_id: "c01",
        score: 0.83,
      },
    ],
    domain: "finance",
    confidence: 0.89,
  });

function inferMockRole(email: string): UserRole {
  const lower = email.toLowerCase();
  if (lower.startsWith("finance")) return "finance";
  if (lower.startsWith("hr")) return "hr";
  if (lower.startsWith("employee")) return "employee";
  return "admin";
}

function formatNameFromEmail(email: string): string {
  const localPart = email.split("@")[0] ?? "User";
  return localPart
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export async function mockLogin(
  credentials: LoginRequest,
): Promise<LoginResponse> {
  const normalizedEmail = credentials.email.trim().toLowerCase();
  const isDefaultDemoUser =
    normalizedEmail === MOCK_DEMO_USER.email.toLowerCase();

  const user: AuthUser = isDefaultDemoUser
    ? MOCK_DEMO_USER
    : {
        id: `usr-mock-${normalizedEmail.replace(/[^a-z0-9]/g, "-")}`,
        email: normalizedEmail,
        name: formatNameFromEmail(normalizedEmail),
        role: inferMockRole(normalizedEmail),
        department: "Enterprise Workspace",
      };

  return LoginResponseSchema.parse({
    access_token: `mock-jwt-${user.id}`,
    token_type: "bearer",
    user,
  });
}

export async function mockUploadDocument(filename: string): Promise<AgentResponse> {
  const lower = filename.toLowerCase();
  if (lower.includes("cv") || lower.includes("resume")) {
    return MOCK_HR_CV_RESPONSE;
  }
  if (lower.includes("review") || lower.includes("scan") || lower.includes("low")) {
    return MOCK_INVOICE_NEEDS_REVIEW;
  }
  return MOCK_INVOICE_HIGH_CONFIDENCE;
}

export async function mockSubmitQuery(
  request: QueryRequest,
): Promise<QueryResponse> {
  const q = request.question.toLowerCase();
  if (q.includes("leave") || q.includes("vacation") || q.includes("اجاز")) {
    return QueryResponseSchema.parse({
      answer:
        "Full-time employees accrue 21 working days of paid annual leave per calendar year, with up to 5 unused days eligible for carry-over into Q1.",
      sources: [
        {
          doc: "hr/hr_01_leave_attendance.txt",
          chunk_id: "c01",
          score: 0.93,
        },
      ],
      domain: "hr",
      confidence: 0.92,
    });
  }
  return MOCK_RAG_QUERY_RESPONSE;
}
