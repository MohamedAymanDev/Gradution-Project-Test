import { appConfig } from "@/lib/config";
import { apiClient, normalizeApiError } from "@/services/api";
import { mockUploadDocument } from "@/services/mocks";
import {
  AgentResponseSchema,
  DocumentTypeSchema,
  type AgentResponse,
} from "@/types/contracts";

export interface UploadDocumentOptions {
  readonly onUploadProgress?: (percentage: number) => void;
  readonly useMock?: boolean;
  /** What the backend did with the index for this upload. */
  readonly onSummary?: (summary: UploadIndexSummary) => void;
}

/**
 * Adapts backend upload payloads into the Plan `AgentResponse` (p. 11).
 *
 * - SOURCE-CONFIRMED: the direct `AgentResponse` shape (Plan p. 11) is validated as-is.
 *   `validation.needs_review` is owned by the backend (Plan pp. 14, 23) and is never
 *   recomputed for this shape.
 * - TEMPORARY COMPATIBILITY (awaiting P1/P3/P4 confirmation): `docs/CONTRACTS.md`
 *   `DocumentResult` (`doc_type`, `structured_data`, `confidence_score`) has no
 *   `needs_review` and no `agent`. Only for that legacy shape, `needs_review` is derived
 *   from `appConfig.reviewThreshold` (env-configurable, never hardcoded) and `agent` is
 *   inferred from `doc_type`. Remove this branch once the contract is settled.
 */
export function adaptAgentResponse(raw: unknown): AgentResponse {
  const direct = AgentResponseSchema.safeParse(raw);
  if (direct.success) {
    return direct.data;
  }

  if (typeof raw === "object" && raw !== null) {
    const record = raw as Record<string, unknown>;

    // Fallback adapter for `docs/CONTRACTS.md` `DocumentResult` shape
    if (
      typeof record.document_id === "string" &&
      typeof record.doc_type === "string" &&
      typeof record.structured_data === "object" &&
      record.structured_data !== null
    ) {
      const parsedDocType = DocumentTypeSchema.safeParse(record.doc_type);
      const confidence =
        typeof record.confidence_score === "number"
          ? record.confidence_score
          : 0;
      const docType = parsedDocType.success ? parsedDocType.data : "generic";
      const inferredAgent =
        docType === "invoice"
          ? "finance"
          : docType === "cv" || docType === "resume"
            ? "hr"
            : docType === "email"
              ? "email"
              : "supervisor";

      return AgentResponseSchema.parse({
        document_id: record.document_id,
        document_type: docType,
        agent: inferredAgent,
        result: record.structured_data as Record<string, unknown>,
        validation: {
          needs_review: confidence < appConfig.reviewThreshold,
        },
        confidence,
      });
    }
  }

  return AgentResponseSchema.parse(raw);
}

export async function uploadDocument(
  file: File,
  options: UploadDocumentOptions = {},
): Promise<AgentResponse> {
  const useMock = options.useMock ?? appConfig.useMock;
  try {
    if (useMock) {
      options.onUploadProgress?.(100);
      return await mockUploadDocument(file.name);
    }

    const formData = new FormData();
    formData.append("file", file);

    const response = await apiClient.post<unknown>(
      "/documents/upload",
      formData,
      {
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total && progressEvent.total > 0) {
            const pct = Math.round(
              (progressEvent.loaded * 100) / progressEvent.total,
            );
            options.onUploadProgress?.(pct);
          }
        },
      },
    );

    const adapted = adaptBackendUpload(response.data);
    if (adapted) {
      options.onSummary?.(adapted.summary);
      return adapted.response;
    }
    return adaptAgentResponse(response.data);
  } catch (error) {
    throw normalizeApiError(error);
  }
}

/**
 * What the backend reports about indexing an upload (P3, `POST /documents/upload`).
 *
 * The document is chunked, embedded and written to the retrieval index inside the
 * upload request, so this is the proof the document is answerable straight away:
 * `chunkCount` chunks, in `indexBackend`, using `embedder`. When indexing failed the
 * upload still succeeded, and `indexError` says why.
 */
export interface UploadIndexSummary {
  readonly chunkCount: number;
  readonly indexed: boolean;
  readonly indexBackend: string;
  readonly embedder: string;
  readonly indexError: string;
  readonly needsReview: boolean;
  readonly reviewReasons: readonly string[];
}

export interface UploadAdaptation {
  readonly response: AgentResponse;
  readonly summary: UploadIndexSummary;
}

function readNumber(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value : "";
}

function readStringArray(record: Record<string, unknown>, key: string): string[] {
  const value = record[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/**
 * Adapts the backend's upload response:
 * `{ document: { id, filename, doc_type, department, classification_level,
 *    confidence_score, structured_data, created_at }, needs_review, review_reasons,
 *    chunk_count, indexed, index_backend, embedder, index_error }`
 *
 * Returns `null` for any other shape so the older adapters still apply.
 */
export function adaptBackendUpload(raw: unknown): UploadAdaptation | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const document = record.document;
  if (typeof document !== "object" || document === null) {
    return null;
  }
  const doc = document as Record<string, unknown>;
  if (typeof doc.id !== "string" || typeof doc.doc_type !== "string") {
    return null;
  }

  const structured =
    typeof doc.structured_data === "object" && doc.structured_data !== null
      ? (doc.structured_data as Record<string, unknown>)
      : {};
  const parsedDocType = DocumentTypeSchema.safeParse(doc.doc_type);
  const docType = parsedDocType.success ? parsedDocType.data : "generic";
  const agent =
    docType === "invoice"
      ? "finance"
      : docType === "cv" || docType === "resume"
        ? "hr"
        : docType === "email"
          ? "email"
          : "supervisor";
  const confidence = readNumber(doc, "confidence_score");
  const needsReview = record.needs_review === true;
  const reviewReasons = readStringArray(record, "review_reasons");

  const response = AgentResponseSchema.parse({
    document_id: doc.id,
    document_type: docType,
    agent,
    result: {
      ...structured,
      filename: readString(doc, "filename"),
      department: readString(doc, "department"),
      classification_level: readNumber(doc, "classification_level"),
      created_at: readString(doc, "created_at"),
      chunk_count: readNumber(record, "chunk_count"),
      indexed: record.indexed === true,
      index_backend: readString(record, "index_backend"),
      embedder: readString(record, "embedder"),
      review_reasons: reviewReasons,
    },
    validation: { needs_review: needsReview },
    confidence,
  });

  return {
    response,
    summary: {
      chunkCount: readNumber(record, "chunk_count"),
      indexed: record.indexed === true,
      indexBackend: readString(record, "index_backend"),
      embedder: readString(record, "embedder"),
      indexError: readString(record, "index_error"),
      needsReview,
      reviewReasons,
    },
  };
}

/** One indexed chunk of a document, as the results screen shows it. */
export interface DocumentChunk {
  readonly chunkId: number;
  readonly text: string;
  readonly domain: string;
  readonly classificationLevel: number;
  readonly origin: string;
}

/** Full detail of one stored document (`GET /documents/{id}`). */
export interface DocumentDetail {
  readonly id: string;
  readonly filename: string;
  readonly docType: string;
  readonly department: string;
  readonly domain: string;
  readonly classificationLevel: number;
  readonly confidenceScore: number;
  readonly structuredData: Record<string, unknown>;
  readonly extractedText: string;
  readonly chunkCount: number;
  readonly indexed: boolean;
  readonly createdAt: string;
  readonly chunks: readonly DocumentChunk[];
}

export function adaptDocumentDetail(raw: unknown): DocumentDetail {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("Unexpected document detail response.");
  }
  const record = raw as Record<string, unknown>;
  const chunks = Array.isArray(record.chunks) ? record.chunks : [];
  return {
    id: readString(record, "id"),
    filename: readString(record, "filename"),
    docType: readString(record, "doc_type"),
    department: readString(record, "department"),
    domain: readString(record, "domain"),
    classificationLevel: readNumber(record, "classification_level"),
    confidenceScore: readNumber(record, "confidence_score"),
    structuredData:
      typeof record.structured_data === "object" && record.structured_data !== null
        ? (record.structured_data as Record<string, unknown>)
        : {},
    extractedText: readString(record, "extracted_text"),
    chunkCount: readNumber(record, "chunk_count"),
    indexed: record.indexed === true,
    createdAt: readString(record, "created_at"),
    chunks: chunks
      .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
      .map((item) => ({
        chunkId: readNumber(item, "chunk_id"),
        text: readString(item, "text"),
        domain: readString(item, "domain"),
        classificationLevel: readNumber(item, "classification_level"),
        origin: readString(item, "origin"),
      })),
  };
}

export async function fetchDocumentDetail(documentId: string): Promise<DocumentDetail> {
  try {
    const response = await apiClient.get<unknown>(`/documents/${documentId}`);
    return adaptDocumentDetail(response.data);
  } catch (error) {
    throw normalizeApiError(error);
  }
}

/** One row of the stored-document list (`GET /documents`). */
export interface DocumentSummary {
  readonly id: string;
  readonly filename: string;
  readonly docType: string;
  readonly department: string;
  readonly classificationLevel: number;
  readonly confidenceScore: number;
  readonly chunkCount: number;
  readonly indexed: boolean;
  readonly createdAt: string;
}

export function adaptDocumentSummary(raw: unknown): DocumentSummary {
  const record = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    id: readString(record, "id"),
    filename: readString(record, "filename"),
    docType: readString(record, "doc_type"),
    department: readString(record, "department"),
    classificationLevel: readNumber(record, "classification_level"),
    confidenceScore: readNumber(record, "confidence_score"),
    chunkCount: readNumber(record, "chunk_count"),
    indexed: record.indexed === true,
    createdAt: readString(record, "created_at"),
  };
}

/** The documents this user is allowed to see, newest first. */
export async function listDocuments(): Promise<DocumentSummary[]> {
  try {
    const response = await apiClient.get<unknown>("/documents");
    const rows = Array.isArray(response.data) ? response.data : [];
    return rows.map(adaptDocumentSummary).filter((row) => row.id.length > 0);
  } catch (error) {
    throw normalizeApiError(error);
  }
}
