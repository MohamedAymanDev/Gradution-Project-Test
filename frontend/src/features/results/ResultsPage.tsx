import { CheckCircle2, FileText, Layers, RefreshCw, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { useResult } from "@/context/result-context";
import { cn } from "@/lib/utils";
import {
  fetchDocumentDetail,
  listDocuments,
  type DocumentDetail,
  type DocumentSummary,
} from "@/services/documents";

const moneyFormatter = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatValue(value: unknown, key = ""): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) {
    return value.length ? value.map((item) => formatValue(item, key)).join(", ") : "—";
  }
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "number") {
    // Amounts are the fields a person checks first; show them as money, not 15960.
    return /amount|total|value|price|balance/i.test(key)
      ? moneyFormatter.format(value)
      : String(value);
  }
  return String(value);
}

/** Drop the extractor's duplicate aliases (amount / total_amount with one value). */
function collapseDuplicateFields(
  entries: readonly (readonly [string, unknown])[],
): [string, unknown][] {
  const kept: [string, unknown][] = [];
  const seenValues = new Set<string>();
  for (const [key, value] of entries) {
    if (typeof value === "number" || typeof value === "string") {
      const signature = `${String(value)}`;
      if (seenValues.has(signature) && /amount|total/i.test(key)) {
        continue;
      }
      seenValues.add(signature);
    }
    kept.push([key, value]);
  }
  return kept;
}

function formatFieldName(key: string): string {
  return key
    .replace(/[_.]/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatTimestamp(value: string): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

function confidenceTone(confidence: number): "success" | "warning" | "error" {
  if (confidence >= 0.85) return "success";
  if (confidence >= 0.6) return "warning";
  return "error";
}

export interface ResultsPageProps {
  readonly useMock?: boolean;
}

export function ResultsPage({ useMock = false }: ResultsPageProps = {}) {
  const { latestResult, previewUrl } = useResult();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeId = selectedId ?? latestResult?.document_id ?? null;

  const loadList = useCallback(async () => {
    if (useMock) return;
    try {
      setDocuments(await listDocuments());
    } catch {
      // The list is a convenience; the detail below still works on its own.
    }
  }, [useMock]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!activeId || useMock) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    fetchDocumentDetail(activeId)
      .then((loaded) => {
        if (!cancelled) setDetail(loaded);
      })
      .catch((caught: { message?: string }) => {
        if (!cancelled) setError(caught?.message ?? "Could not load this document.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, useMock]);

  const structuredFields = useMemo<[string, unknown][]>(() => {
    if (detail) return collapseDuplicateFields(Object.entries(detail.structuredData ?? {}));
    if (latestResult) {
      return collapseDuplicateFields(Object.entries(latestResult.result).filter(
        ([key]) =>
          ![
            "chunk_count",
            "indexed",
            "index_backend",
            "embedder",
            "review_reasons",
            "filename",
            "department",
            "classification_level",
            "created_at",
          ].includes(key),
      ));
    }
    return [];
  }, [detail, latestResult]);

  const chunkCount =
    detail?.chunkCount ??
    (typeof latestResult?.result.chunk_count === "number"
      ? (latestResult.result.chunk_count as number)
      : 0);
  const indexed =
    detail?.indexed ?? (latestResult ? latestResult.result.indexed === true : false);
  const indexBackend = String(latestResult?.result.index_backend ?? "");
  const embedder = String(latestResult?.result.embedder ?? "");
  const confidence = detail?.confidenceScore ?? latestResult?.confidence ?? 0;
  const needsReview =
    detail !== null
      ? confidence < 0.85
      : latestResult?.validation.needs_review === true;

  if (!latestResult && !detail) {
    return (
      <section className="flex flex-col gap-6">
        <header>
          <span className="font-sans text-xs font-semibold tracking-wider text-fg-muted uppercase">
            Extraction
          </span>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-fg-primary md:text-[28px]">
            Processing Results
          </h1>
          <p className="mt-1 font-sans text-sm text-fg-secondary">
            What was read from a document, how confident the extraction is, and what
            retrieval can see.
          </p>
        </header>

        <Card>
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <FileText aria-hidden="true" className="h-8 w-8 text-fg-muted" />
            <p className="font-sans text-sm font-medium text-fg-primary">
              No document has been processed in this session
            </p>
            <p className="max-w-md font-sans text-xs text-fg-secondary">
              Upload a document and its extracted fields, confidence and indexed chunks
              appear here. {documents.length > 0 ? "Earlier documents are listed below." : ""}
            </p>
            <Button variant="primary" size="sm" onClick={() => window.location.assign("/upload")}>
              Upload a document
            </Button>
          </div>
        </Card>

        {documents.length > 0 && (
          <DocumentList documents={documents} onSelect={setSelectedId} activeId={activeId} />
        )}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="font-sans text-xs font-semibold tracking-wider text-fg-muted uppercase">
            Extraction
          </span>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-fg-primary md:text-[28px]">
            Processing Results
          </h1>
          <p className="mt-1 font-sans text-sm text-fg-secondary">
            {detail?.filename ?? String(latestResult?.result.filename ?? "Latest document")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={confidenceTone(confidence)}>
            {Math.round(confidence * 100)}% confidence
          </Badge>
          <Badge variant="neutral">
            {detail?.docType ?? latestResult?.document_type ?? "unknown"}
          </Badge>
          {indexed ? (
            <Badge variant="success">indexed</Badge>
          ) : (
            <Badge variant="warning">not indexed</Badge>
          )}
        </div>
      </header>

      {needsReview && (
        <Alert variant="warning" title="Flagged for review">
          The extraction confidence is below the review threshold. Confirm these fields before
          anything downstream uses them.
        </Alert>
      )}

      {error && (
        <Alert variant="error" title="Could not load the document detail">
          {error}
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Extracted fields</CardTitle>
              <CardDescription>
                Straight from the document. Nothing here is inferred.
              </CardDescription>
            </CardHeader>
            <div className="px-6 pb-6">
              {structuredFields.length === 0 ? (
                <p className="font-sans text-sm text-fg-secondary">
                  No structured fields were found in this document.
                </p>
              ) : (
                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                  {structuredFields.map(([key, value]) => (
                    <div key={key} className="min-w-0">
                      <dt className="font-sans text-xs font-medium tracking-wide text-fg-muted uppercase">
                        {formatFieldName(key)}
                      </dt>
                      <dd className="mt-0.5 truncate font-sans text-sm text-fg-primary">
                        {formatValue(value, key)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Indexed chunks</CardTitle>
              <CardDescription>
                What retrieval can match against this document
                {indexBackend ? ` (${indexBackend}${embedder ? `, ${embedder}` : ""})` : ""}.
              </CardDescription>
            </CardHeader>
            <div className="px-6 pb-6">
              {isLoading && <Skeleton className="h-24 w-full rounded-md" />}
              {!isLoading && (detail?.chunks.length ?? 0) === 0 && (
                <p className="font-sans text-sm text-fg-secondary">
                  {indexed
                    ? "No chunks are stored for this document."
                    : "This document was stored but not indexed, so it cannot be searched yet."}
                </p>
              )}
              <ol className="flex flex-col gap-3">
                {detail?.chunks.map((chunk) => (
                  <li
                    key={chunk.chunkId}
                    className="rounded-md border border-border-token-subtle bg-surface-subtle p-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-fg-muted">
                        chunk {chunk.chunkId + 1}
                      </span>
                      <Badge variant="neutral">{chunk.domain || "company"}</Badge>
                    </div>
                    <p className="mt-1 line-clamp-4 font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-fg-secondary">
                      {chunk.text}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card variant="subtle">
            <CardHeader>
              <CardTitle>Indexing</CardTitle>
            </CardHeader>
            <div className="flex flex-col gap-3 px-6 pb-6">
              <div className="flex items-center gap-2">
                <Layers aria-hidden="true" className="h-4 w-4 text-fg-muted" />
                <span className="font-sans text-sm text-fg-primary">
                  {chunkCount} chunk{chunkCount === 1 ? "" : "s"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {indexed ? (
                  <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-status-success-fg" />
                ) : (
                  <ShieldAlert aria-hidden="true" className="h-4 w-4 text-status-warning-fg" />
                )}
                <span className="font-sans text-sm text-fg-primary">
                  {indexed ? "Searchable" : "Not searchable yet"}
                </span>
              </div>
              <dl className="mt-1 flex flex-col gap-1 font-sans text-xs text-fg-secondary">
                <div className="flex justify-between gap-2">
                  <dt>Department</dt>
                  <dd className="text-fg-primary">{detail?.department || "—"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Clearance</dt>
                  <dd className="text-fg-primary">
                    {detail ? `L${detail.classificationLevel}` : "—"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Stored</dt>
                  <dd className="text-fg-primary">
                    {formatTimestamp(detail?.createdAt ?? String(latestResult?.result.created_at ?? ""))}
                  </dd>
                </div>
              </dl>
              {activeId && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void loadList();
                    setSelectedId(activeId);
                  }}
                >
                  <RefreshCw aria-hidden="true" className="h-4 w-4" />
                  Reload
                </Button>
              )}
            </div>
          </Card>

          {previewUrl && (
            <Card>
              <CardHeader>
                <CardTitle>Source file</CardTitle>
                <CardDescription>The document this result came from.</CardDescription>
              </CardHeader>
              <div className="px-6 pb-6">
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-sans text-sm text-fg-link underline-offset-4 hover:underline"
                >
                  Open the uploaded file
                </a>
              </div>
            </Card>
          )}

          {documents.length > 0 && (
            <DocumentList documents={documents} onSelect={setSelectedId} activeId={activeId} />
          )}
        </div>
      </div>

      <p className="font-sans text-xs text-fg-muted">
        Wrong document?{" "}
        <Link to="/upload" className="text-fg-link underline-offset-4 hover:underline">
          Upload another
        </Link>
        , or ask about these documents in{" "}
        <Link to="/chat" className="text-fg-link underline-offset-4 hover:underline">
          Chat
        </Link>
        .
      </p>
    </section>
  );
}

function DocumentList({
  documents,
  onSelect,
  activeId,
}: {
  readonly documents: readonly DocumentSummary[];
  readonly onSelect: (id: string) => void;
  readonly activeId: string | null;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Documents you can see</CardTitle>
        <CardDescription>Filtered by your clearance level.</CardDescription>
      </CardHeader>
      <ul className="flex flex-col divide-y divide-border-token-subtle px-2 pb-2">
        {documents.map((document) => (
          <li key={document.id}>
            <button
              type="button"
              onClick={() => onSelect(document.id)}
              aria-current={document.id === activeId}
              className={cn(
                "flex w-full flex-col gap-1 rounded-md px-3 py-2 text-left transition-colors duration-ag-fast hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-border-token-focus-light focus-visible:outline-none",
                document.id === activeId && "bg-surface-selected",
              )}
            >
              <span className="truncate font-sans text-sm text-fg-primary">
                {document.filename}
              </span>
              <span className="font-sans text-xs text-fg-muted">
                {document.docType} · {document.chunkCount} chunk
                {document.chunkCount === 1 ? "" : "s"} ·{" "}
                {Math.round(document.confidenceScore * 100)}%
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default ResultsPage;
