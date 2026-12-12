import { z } from "zod";

/**
 * Authoritative Frontend Data Contracts & Zod v4 Schemas.
 *
 * Derived strictly from:
 * 1. `Agentica_Phase1_Plan.pdf` (pp. 10–11, 28, 30, 37, 40)
 * 2. `AGENTICA-AI/docs/CONTRACTS.md` (T1)
 *
 * Uses Zod v4 (`zod@4.6.7`) syntax exclusively (`z.email()`, `error.issues`).
 */

/**
 * Roles, Access Levels, and Departments locked to finalized P3 Backend Contract (`T16`).
 * `UserRoleSchema` normalizes incoming role strings with `.toLowerCase()` and defaults
 * omitted/empty roles safely to `"employee"`.
 */
export const USER_ROLES = ["admin", "finance", "hr", "employee"] as const;
const UserRoleEnumSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof UserRoleEnumSchema>;

export const UserRoleSchema: z.ZodType<UserRole> = z.preprocess((val) => {
  if (val === undefined || val === null || val === "") {
    return "employee";
  }
  return typeof val === "string" ? val.trim().toLowerCase() : val;
}, UserRoleEnumSchema);

export const ACCESS_LEVELS = ["L1", "L2", "L3", "L4"] as const;
export const AccessLevelSchema = z.enum(ACCESS_LEVELS);
export type AccessLevel = z.infer<typeof AccessLevelSchema>;

export const DEPARTMENTS = [
  "finance",
  "hr",
  "legal",
  "support",
  "general",
] as const;
export const DepartmentSchema = z.enum(DEPARTMENTS);
export type Department = z.infer<typeof DepartmentSchema>;

export const AuthUserSchema = z.object({
  id: z.string().min(1),
  email: z.email(),
  name: z.string().min(1),
  role: UserRoleSchema,
  department: z.string().min(1).optional(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().pipe(z.email()),
  password: z.string().min(1, "Password is required."),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const LoginResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().min(1).default("bearer"),
  user: AuthUserSchema,
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

/**
 * Union of document types across two sources. UI logic must NOT branch on the
 * temporary values; only adapters may map them.
 *
 * - `invoice`  — source-confirmed (Plan p. 10; also CONTRACTS.md L14)
 * - `email`    — source-confirmed (Plan p. 10; also CONTRACTS.md L14)
 * - `resume`   — source-confirmed (Plan p. 10)
 * - `other`    — source-confirmed (Plan p. 10)
 * - `cv`       — TEMPORARY (CONTRACTS.md L14 only); owner to confirm: P4 (DocAI) / P1
 * - `generic`  — TEMPORARY (CONTRACTS.md L14 only); owner to confirm: P4 (DocAI) / P1
 */
export const DocumentTypeSchema = z.enum([
  "invoice",
  "resume",
  "cv",
  "email",
  "other",
  "generic",
]);
export type DocumentType = z.infer<typeof DocumentTypeSchema>;

/**
 * Dynamic boolean rule map plus mandatory `needs_review` flag
 * (`Agentica_Phase1_Plan.pdf` pp. 11, 28 & `21_Phase1_Agentica_Overrides.md` §3.2).
 */
export const ValidationResultSchema = z
  .object({
    needs_review: z.boolean(),
  })
  .catchall(z.boolean());

export type ValidationResult = {
  needs_review: boolean;
  [ruleKey: string]: boolean;
};

export const AgentResponseSchema = z.object({
  document_id: z.string().min(1),
  document_type: DocumentTypeSchema,
  agent: z.string().min(1),
  result: z.record(z.string(), z.unknown()),
  validation: ValidationResultSchema,
  confidence: z.number().min(0).max(1),
});
export type AgentResponse = z.infer<typeof AgentResponseSchema>;

export const QuerySourceSchema = z.object({
  doc: z.string().min(1),
  chunk_id: z.string().min(1),
  score: z.number().min(0).max(1),
  /** Which stored document the chunk came from, when the backend says so. */
  doc_id: z.string().optional(),
  /** `upload`, `knowledge_base` or `table`: what kind of source this is. */
  origin: z.string().optional(),
  /** The row behind the hit (contract, candidate, event), joined by the bridge. */
  record: z.record(z.string(), z.unknown()).optional(),
});
export type QuerySource = z.infer<typeof QuerySourceSchema>;

export const QueryRequestSchema = z.object({
  question: z.string().trim().min(1, "Question cannot be empty."),
  /** Optional department scope: company, finance or hr. */
  domain: z.string().optional(),
});
export type QueryRequest = z.infer<typeof QueryRequestSchema>;

export const QueryResponseSchema = z.object({
  answer: z.string(),
  sources: z.array(QuerySourceSchema),
  domain: z.string().min(1),
  confidence: z.number().min(0).max(1),
  /** `success`, `requires_review` or `failed`, straight from the backend. */
  status: z.string().optional(),
  agent: z.string().optional(),
  execution_time_ms: z.number().optional(),
});
export type QueryResponse = z.infer<typeof QueryResponseSchema>;

export const NormalizedApiErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  status: z.number().int().min(0),
});
export type NormalizedApiError = z.infer<typeof NormalizedApiErrorSchema>;

/**
 * Formats a Zod v4 error into a concise, human-readable validation message
 * using `error.issues` (never deprecated Zod v3 `error.errors`).
 */
export function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
      return `${path}${issue.message}`;
    })
    .join("; ");
}
