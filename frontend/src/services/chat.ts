import { appConfig } from "@/lib/config";
import { apiClient, normalizeApiError } from "@/services/api";
import { mockSubmitQuery } from "@/services/mocks";
import {
  QueryRequestSchema,
  QueryResponseSchema,
  type QueryRequest,
  type QueryResponse,
} from "@/types/contracts";

/**
 * Adapts RAG query responses across Phase 1 Plan (`POST /query` p. 11)
 * and `docs/CONTRACTS.md` / P2 retriever source item shapes (`source_document` / numeric `chunk_id`).
 */
export function adaptQueryResponse(raw: unknown): QueryResponse {
  const direct = QueryResponseSchema.safeParse(raw);
  if (direct.success) {
    return direct.data;
  }

  if (typeof raw === "object" && raw !== null) {
    const record = raw as Record<string, unknown>;
    const rawSources = Array.isArray(record.sources) ? record.sources : [];
    const normalizedSources = rawSources
      .filter(
        (item): item is Record<string, unknown> =>
          typeof item === "object" && item !== null,
      )
      .map((item) => ({
        doc:
          typeof item.doc === "string"
            ? item.doc
            : typeof item.source_document === "string"
              ? item.source_document
              : typeof item.source === "string"
                ? item.source
                : "unknown",
        chunk_id:
          typeof item.chunk_id === "string"
            ? item.chunk_id
            : typeof item.chunk_id === "number"
              ? String(item.chunk_id)
              : "0",
        score: typeof item.score === "number" ? item.score : 0,
        ...(typeof item.doc_id === "string" ? { doc_id: item.doc_id } : {}),
        ...(typeof item.origin === "string" ? { origin: item.origin } : {}),
        ...(typeof item.record === "object" && item.record !== null
          ? { record: item.record as Record<string, unknown> }
          : {}),
      }));

    return QueryResponseSchema.parse({
      answer: typeof record.answer === "string" ? record.answer : "",
      sources: normalizedSources,
      domain:
        typeof record.domain === "string" && record.domain.length > 0
          ? record.domain
          : "general",
      confidence: typeof record.confidence === "number" ? record.confidence : 0,
      ...(typeof record.status === "string" ? { status: record.status } : {}),
      ...(typeof record.agent === "string" ? { agent: record.agent } : {}),
      ...(typeof record.execution_time_ms === "number"
        ? { execution_time_ms: record.execution_time_ms }
        : {}),
    });
  }

  return QueryResponseSchema.parse(raw);
}

export async function submitQuery(
  payload: QueryRequest,
  useMock: boolean = appConfig.useMock,
): Promise<QueryResponse> {
  try {
    const validRequest = QueryRequestSchema.parse(payload);
    if (useMock) {
      return await mockSubmitQuery(validRequest);
    }
    const response = await apiClient.post<unknown>("/query", validRequest);
    return adaptQueryResponse(response.data);
  } catch (error) {
    throw normalizeApiError(error);
  }
}
