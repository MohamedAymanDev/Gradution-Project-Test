# Agentica Frontend (P5) — Engineering Decisions Register

## 1. Review Threshold Default (`0.7`)
- **Decision:** `DEFAULT_REVIEW_THRESHOLD` in `src/lib/config.ts` and `VITE_REVIEW_THRESHOLD` in `.env.example` are set to `0.7` (env-configurable within `[0, 1]`).
- **Conflict Record:** `"Conflict: Phase A Initial Task Brief=0.85 vs Plan=0.7, resolved to Plan, needs P1/P3 confirmation."`
- **Authoritative Evidence:** `Agentica_Phase1_Plan.pdf` `p. 14 / 43` (`.env.example`: `REVIEW_THRESHOLD=0.7`) and `p. 23 / 43` (`backend/app/agents/supervisor.py`: `REVIEW_THRESHOLD = 0.7`), corroborated by `21_Phase1_Agentica_Overrides.md` §2 & §3.1. (Note: `85%` in the Plan refers to the `Extraction F1 >= 85%` evaluation exit gate on `pp. 4, 38, 41`, not `REVIEW_THRESHOLD`.)

## 2. Single API Base URL Variable (`VITE_API_URL`) & `"/api"` Fallback
- **Decision:** Standardized exclusively on `VITE_API_URL` (all `VITE_API_BASE_URL` references removed). When unset, `parseApiBaseUrl` defaults to `"/api"`, accepts both valid `http://`/`https://` URLs and root-relative paths starting with a single `/`, and strips trailing slashes (preserving `"/"`).
- **Reason & Plan Reference:** `Agentica_Phase1_Plan.pdf` `p. 34 / 43` (`frontend/Dockerfile`: `ARG VITE_API_URL=/api`, `ENV VITE_API_URL=$VITE_API_URL VITE_USE_MOCK=false`), `p. 35 / 43` (`frontend/nginx.conf`: `location /api/ { proxy_pass http://backend:8000/; }`), and `p. 37 / 43` (`T21`: production base URL `/api`). Local Vite dev uses `frontend/.env.development` (`VITE_API_URL=http://localhost:8000`, `VITE_USE_MOCK=true`), while production builds without `.env` default safely to `useMock: false` and `apiBaseUrl: "/api"`.

## 3. CSS `:dir(rtl)` Selector & Browser Support Baseline
- **Decision:** `src/styles/globals.css` keeps `:lang(ar), [dir="rtl"], :dir(rtl) { letter-spacing: 0; }` unlayered and omits `[dir="auto"]` so Latin copy inside `dir="auto"` retains standard letter-spacing while `:dir(rtl)` protects RTL/Arabic runs resolved dynamically inside `dir="auto"`.
- **Browser Compatibility:** `:dir()` requires **Chrome/Edge 120+, Firefox 49+, Safari 16.4+**. Inspection of `Agentica_Phase1_Plan.pdf` (`pp. 1–43`) and Design System `v1.2.3` confirms no conflicting legacy browser-support target exists, and Tailwind CSS v4 (`@tailwindcss/vite`) already requires an evergreen browser baseline (Safari 16.4+, Chrome/Edge 111+, Firefox 128+).

## 4. Token Validation Script (`pnpm check:tokens`) vs. CI Independence
- **Decision:** `pnpm check:tokens` (`scripts/check-tokens.mjs`) is a **manual local developer check**, not a CI dependency. When `AGENTICA_VALIDATOR_PATH` is set locally, it runs `validate-tokens.py --scan-src` against `frontend/src`; when unset, it prints the expected local command and exits `0`.
- **Reason:** `agentica-handoff/` lives outside the `AGENTICA-AI/` Git repository, so CI must not read it.
- **Layout parity (CI-safe):** `src/design/design-tokens.snapshot.json` is a copy of `exports/design-tokens.json` (Design System pack `v1.2.3`), and `src/design/layout-parity.test.ts` asserts every value in `LAYOUT_TOKENS` equals its `layout.*` token in that snapshot (fails on a missing key or a different value). Snapshot SHA-256: `42D0C054D8126B09CEC7E46C51AF6FCF68F6133C74CE024CBA796502AD2AE7E3`. Re-copy and re-hash when the pack version changes.
- **Icon scales:** `icon.*` values are NOT in `design-tokens.json`; they come from `07_Iconography_System.md` §2. The assertions in `src/App.test.tsx` for `ICON_TOKENS`, `ICON_SIZE_PX`, and `ICON_STROKE_WIDTH` are a hand-written regression check against that document, not a parity check.
- `eslint-rules/no-hardcoded-hex.js` enforces token color hygiene during `pnpm lint`.

## 5. Form Controller Library Lock
- **Decision:** `"Form library: react-hook-form + @hookform/resolvers — approved by P5 Lead."` Retained in `package.json` alongside `zod` for upcoming Phase C authentication and upload forms.
- **Approval date/reference:** 2026-12-01 — approved by P5 Lead (Maisoun). (A previous revision of this file stated `2026-11-29`; that was the date of the task, not a recorded approval, and was removed.)

## 6. Phase B Contract Discrepancies & Adapter Reconciliations (`Plan` vs. `docs/CONTRACTS.md`)
`docs/CONTRACTS.md` is owned by the backend/contract owners and is **not** edited by P5. All compatibility handling lives only in `src/services/*` adapters and `src/types/contracts.ts`; UI components consume the normalized types and never branch on temporary values.

Legend: **Source-confirmed** = stated in `Agentica_Phase1_Plan.pdf` (Plan). **TEMPORARY** = compatibility alternative taken only from `docs/CONTRACTS.md` / backend code, awaiting owner confirmation, to be removed once settled.

### 6.1 Error envelope
| Shape | Status | Source | Owner to confirm |
|---|---|---|---|
| `{ error: { code, message } }` | Source-confirmed | Plan p. 11 | — |
| `{ error_code, message, details?, timestamp? }` | TEMPORARY | `docs/CONTRACTS.md` L78–83 | P1/P4 (backend error handler) |
| `{ detail: string \| [{ msg }] }` | TEMPORARY | FastAPI default | P1/P4 |

`normalizeApiError()` (`src/services/api.ts`) normalizes all of these plus network/timeout/Zod v4 (`error.issues`) failures to `{ code, message, status }`.

### 6.2 `DocumentType` enum (union kept; adapters only)
| Value | Status | Source | Owner to confirm |
|---|---|---|---|
| `invoice`, `email` | Source-confirmed | Plan p. 10 (also CONTRACTS.md L14) | — |
| `resume`, `other` | Source-confirmed | Plan p. 10 | — |
| `cv` | TEMPORARY | `docs/CONTRACTS.md` L14 only | P4 (DocAI) / P1 |
| `generic` | TEMPORARY | `docs/CONTRACTS.md` L14 only | P4 (DocAI) / P1 |

UI logic must not branch on `cv` / `generic`. Only `adaptAgentResponse()` maps them (to infer `agent`).

### 6.3 Upload response (`POST /documents/upload`)
- **Source-confirmed:** Plan p. 11 `AgentResponse` `{ document_id, document_type, agent, result, validation, confidence }`, validated as-is. `validation.needs_review` is **backend-owned** (Plan pp. 14, 23) and is never recomputed for this shape.
- **TEMPORARY (owner: P1/P3/P4):** `docs/CONTRACTS.md` `DocumentResult` (`doc_type`, `structured_data`, `confidence_score`; no `needs_review`, no `agent`). Only for this legacy shape, `needs_review = confidence < appConfig.reviewThreshold` (env-configurable; `0.7` is only the config default, never hardcoded in the adapter) and `agent` is inferred from `doc_type`. Both are client-side stand-ins, not backend behavior.

### 6.4 RAG query sources (`POST /query`)
- **Source-confirmed:** Plan p. 11 `sources: [{ doc, chunk_id: string, score }]`.
- **TEMPORARY (owner: P2/P3):** `source_document` / `source` (string) and numeric `chunk_id` from `docs/CONTRACTS.md` / `rag/retriever.py`. `adaptQueryResponse()` maps them to `doc` and stringifies `chunk_id`.

### 6.5 Authentication (`POST /auth/login`)
- **Source-confirmed:** Plan `T16` (p. 30): JWT login, roles `admin | finance | hr | employee`; the login stub is described near p. 20. (A previous revision cited `T9`; in the Plan T9 is "FastAPI POC + DB", so that label was removed. Verify the exact page when P1/P4 confirm the response body.)
- **Open (owner: P1/P4):** the exact response body is not in `docs/CONTRACTS.md`. The frontend expects `{ access_token, token_type, user: { id, email, name, role, department? } }`.
- **Trust rule:** user identity is taken **only** from the server's `user` object. The JWT payload is **never decoded** client-side (an unverified payload is not trusted identity). If `user` is missing, login fails with `INVALID_LOGIN_RESPONSE`. A `GET /auth/me`-style endpoint is **not** assumed; if the backend wants token-only login, the owners must define one.

### 6.6 User-scoped `ResultContext` isolation
Persisted `sessionStorage` results (`agentica.latest.result`) bind `ownerUserId: user.id`. Logout, a `401`, or authenticating as a different user purges the stored result and revokes any active `URL.createObjectURL` preview, so one user's result is never exposed to another in the same browser session.

## 7. Phase 1 Navigation & Sidebar Width
- **Navigation (4 items, in order):** `Dashboard` → `/dashboard`, `Upload` → `/upload`, `Results` → `/results`, `Chat` → `/chat`. Basis: `21_Phase1_Agentica_Overrides.md` §5 (Phase 1 pages `Dashboard`, `Upload`, `Result`, `Chat`; "route path strings … are frontend choices") and the P5 Lead's approved naming. `10_Navigation_and_Interaction.md` L9 labels the same item `Documents` (Upload); that is the full-platform target nav and is **not** used in Phase 1. Open nit: Overrides §5 table says `Result` (singular) while the approved label/route is `Results`; kept as approved.
- **Sidebar width:** `256px` at `>= 1280px` (`layout.sidebarWidth`, `xl:w-sidebar`), `240px` at `1024–1279px` (`layout.sidebarCompactWidth`, `w-[240px]`), `72px` collapsed, `280px` off-canvas drawer below `1024px`. This matches `04_Spacing_Layout_and_Grid.md` §2 and `14_Responsive_Design.md` §2; the "256px/240px" in the Phase B report was two breakpoints, not a discrepancy.
- **Open (token hygiene):** the `240px` rail is written as the arbitrary class `w-[240px]` although `layout.sidebarCompactWidth` exists; map it to a theme utility. The `280px` off-canvas drawer width has no token or source in the Design System pack: it is a TEMPORARY implementation choice until a source or token is added.
- **Not covered by tests:** the 256 → 240 → 72 → drawer width switches depend on CSS media queries, which jsdom does not evaluate. They must be checked manually or with a real-browser test (Phase C).

## 8. Login Feature Organization (`src/features/auth/`)
- **Conflicting References:** `Agentica_Phase1_Plan.pdf` illustrates a flat `src/pages/` page organization, whereas `Agentica_Design_System/16_Component_Inventory.md` places Tier 4 domain components under `src/features/<domain>/` and explicitly assigns `LoginSplitLayout` to `src/features/auth/`.
- **Decision:** Implemented the Phase C Login feature under `frontend/src/features/auth/` (`LoginSplitLayout.tsx`, `LoginPage.tsx`, `loginHelpers.ts`, and `LoginPage.test.tsx`), with `src/App.tsx` retaining route composition and guard responsibilities only.
- **Rationale:** Co-locating `LoginSplitLayout` with `LoginPage`, redirect/error helpers, and Login-specific unit/accessibility tests aligns directly with the Component Inventory's Tier 4 `src/features/auth/` boundary and keeps authentication UI, validation, and security behavior self-contained rather than split across `src/pages/` and `src/features/auth/`.
- **Scope Boundary:** This organizational decision applies **only to the Login feature**. Future Phase C pages (`Dashboard`, `Upload`, `Results`, `Chat`) require their own explicit architectural placement decision where applicable.

## 9. Login Visual Reference Alignment & Lazy-Loaded Three.js 3D Neural Brain
- **Approval:** Approved by P5 Lead (2026-12-01) following the Login Visual Reference & Neural Brain Audit, explicitly overriding the earlier Phase 1 deferral of the 3D Neural Brain on `/login`.
- **Dependencies Added:** Added `three` (`dependencies`) and `@types/three` (`devDependencies`) only (`@react-three/fiber` and `@react-three/drei` intentionally excluded per `3D_NEURAL_BRAIN_SPEC.md` §9 to keep bundle weight minimal and avoid React 19 reconciler coupling).
- **Architecture & Placement:** Implemented `src/features/auth/NeuralBrainCanvas.tsx` co-located with `LoginPage.tsx` and `LoginSplitLayout.tsx` (§8) and loaded dynamically via `React.lazy` ONLY when `(min-width: 1024px)` AND `!(prefers-reduced-motion: reduce)` match, keeping Three.js isolated in a separate async chunk out of authenticated workspace routes and mobile/reduced-motion sessions.
- **Visual & Token Guardrails:** `login-bg-clean.webp` renders full-bleed on desktop (`>= 1024px`) without dark washes or vertical borders to preserve its curved Midnight Navy → Ivory Cream boundary; `<Card>` remains solid opaque `bg-surface-card` (`0` `backdrop-blur`); `/assets/logos/logo-full.png` provides the official top-left lockup; and all Three.js palette values resolve from CSS custom properties with normalized numeric RGB fallbacks (`0` hardcoded hex strings).
