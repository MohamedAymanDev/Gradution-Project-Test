import { ArrowRight, CheckCircle2, FileText, UploadCloud } from "lucide-react";
import { useCallback, useId, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { useResult } from "@/context/result-context";
import { appConfig } from "@/lib/config";
import { cn } from "@/lib/utils";
import { uploadDocument, type UploadIndexSummary } from "@/services/documents";
import type { NormalizedApiError } from "@/types/contracts";

/** Mirrors the backend's allowed suffixes (`ALLOWED_SUFFIXES` in documents.py). */
export const ACCEPTED_EXTENSIONS = [
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".tif",
  ".tiff",
  ".txt",
  ".docx",
] as const;

export const ACCEPT_ATTRIBUTE = ACCEPTED_EXTENSIONS.join(",");

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot).toLowerCase();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The client-side rules, in the order a person would hit them. */
export function validateFile(
  file: File,
  maxUploadMb: number = appConfig.maxUploadMb,
): string | null {
  const extension = fileExtension(file.name);
  if (!(ACCEPTED_EXTENSIONS as readonly string[]).includes(extension)) {
    return `"${extension || file.name}" is not a supported file type. Use ${ACCEPTED_EXTENSIONS.join(", ")}.`;
  }
  if (file.size === 0) {
    return "That file is empty.";
  }
  if (file.size > maxUploadMb * 1024 * 1024) {
    return `That file is ${formatBytes(file.size)}. The limit is ${maxUploadMb} MB.`;
  }
  return null;
}

type UploadState = "idle" | "uploading" | "done";

export interface UploadPageProps {
  readonly useMock?: boolean;
}

export function UploadPage({ useMock }: UploadPageProps = {}) {
  const { setLatestResult } = useResult();
  const navigate = useNavigate();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [state, setState] = useState<UploadState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<UploadIndexSummary | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const reset = useCallback(() => {
    setFile(null);
    setProgress(0);
    setState("idle");
    setError(null);
    setSummary(null);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }, []);

  const selectFile = useCallback((next: File | null) => {
    setError(null);
    setSummary(null);
    setState("idle");
    setProgress(0);
    if (!next) {
      setFile(null);
      return;
    }
    const problem = validateFile(next);
    if (problem) {
      setFile(null);
      setError(problem);
      return;
    }
    setFile(next);
  }, []);

  const onInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    selectFile(event.target.files?.[0] ?? null);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    selectFile(event.dataTransfer.files?.[0] ?? null);
  };

  const startUpload = async () => {
    if (!file || state === "uploading") return;
    setState("uploading");
    setError(null);
    setProgress(0);
    try {
      const response = await uploadDocument(file, {
        useMock,
        onUploadProgress: setProgress,
        onSummary: setSummary,
      });
      setLatestResult(response, file);
      setState("done");
      setProgress(100);
    } catch (caught) {
      const normalized = caught as NormalizedApiError;
      setError(
        normalized?.message ||
          "The upload failed before the server answered. Try again.",
      );
      setState("idle");
      setProgress(0);
    }
  };

  return (
    <section className="flex flex-col gap-6">
      <header>
        <span className="font-sans text-xs font-semibold tracking-wider text-fg-muted uppercase">
          Ingestion
        </span>
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-fg-primary md:text-[28px]">
          Upload Document
        </h1>
        <p className="mt-1 max-w-2xl font-sans text-sm text-fg-secondary">
          The document is read, its fields are extracted, and it is indexed before this
          page answers, so it can be searched and asked about straight away.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Choose a file</CardTitle>
          <CardDescription>
            PDF, DOCX, PNG, JPG or TIFF up to {appConfig.maxUploadMb} MB. Scanned pages
            are read with OCR.
          </CardDescription>
        </CardHeader>

        <div className="px-6 pb-6">
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload a document: drop a file here or press Enter to choose one"
            data-testid="upload-dropzone"
            onClick={() => inputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            className={cn(
              "flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors duration-ag-fast",
              "border-border-token-default bg-surface-subtle hover:border-border-token-strong hover:bg-surface-hover",
              "focus-visible:ring-2 focus-visible:ring-border-token-focus-light focus-visible:outline-none",
              isDragging && "border-gold-500 bg-gold-500/10",
            )}
          >
            <UploadCloud aria-hidden="true" className="h-8 w-8 text-fg-muted" />
            <div>
              <p className="font-sans text-sm font-medium text-fg-primary">
                Drop a file here, or click to choose one
              </p>
              <p className="mt-1 font-sans text-xs text-fg-muted">
                {ACCEPTED_EXTENSIONS.join("  ·  ")}
              </p>
            </div>
            <input
              id={inputId}
              ref={inputRef}
              type="file"
              accept={ACCEPT_ATTRIBUTE}
              className="sr-only"
              data-testid="upload-input"
              onChange={onInputChange}
            />
          </div>

          {file && (
            <div
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-token-subtle bg-surface-card px-4 py-3"
              data-testid="selected-file"
            >
              <div className="flex min-w-0 items-center gap-3">
                <FileText aria-hidden="true" className="h-5 w-5 shrink-0 text-fg-muted" />
                <div className="min-w-0">
                  <p className="truncate font-sans text-sm font-medium text-fg-primary">
                    {file.name}
                  </p>
                  <p className="font-sans text-xs text-fg-muted">{formatBytes(file.size)}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={reset} disabled={state === "uploading"}>
                  Remove
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={startUpload}
                  disabled={state === "uploading"}
                >
                  {state === "uploading" ? "Uploading…" : "Upload"}
                </Button>
              </div>
            </div>
          )}

          {state === "uploading" && (
            <div className="mt-4" aria-live="polite">
              <div className="flex items-center justify-between font-sans text-xs text-fg-secondary">
                <span>Reading and indexing the document…</span>
                <span>{progress}%</span>
              </div>
              <div
                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-subtle"
                role="progressbar"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-navy-900 transition-[width] duration-ag-fast"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <Alert className="mt-4" variant="error" title="Upload failed">
              {error}
            </Alert>
          )}

          {state === "done" && summary && (
            <div className="mt-4 flex flex-col gap-3" data-testid="upload-success">
              <Alert variant="success" title="Stored and indexed">
                {summary.indexed
                  ? `${summary.chunkCount} chunk${summary.chunkCount === 1 ? "" : "s"} indexed with ${summary.embedder} in ${summary.indexBackend}. You can ask about this document now.`
                  : summary.indexError ||
                    "The document was stored, but indexing did not finish. It is listed under Results."}
              </Alert>

              {summary.needsReview && (
                <Alert variant="warning" title="Flagged for review">
                  {summary.reviewReasons.includes("low_confidence")
                    ? "The extraction confidence is below the review threshold, so a person should confirm the fields before they are used."
                    : summary.reviewReasons.join(", ") || "This document needs a person to confirm it."}
                </Alert>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" size="sm" onClick={() => navigate("/results")}>
                  View results
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="sm" onClick={reset}>
                  Upload another
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card variant="subtle">
        <div className="flex flex-wrap items-center gap-3 px-6 py-4">
          <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-status-success-fg" />
          <p className="font-sans text-xs text-fg-secondary">
            Every upload is classified, its fields are extracted, and the result is kept with
            its source document so an answer can always point back to it.
          </p>
          <Badge variant="neutral">Phase 1</Badge>
        </div>
      </Card>

      <p className="font-sans text-xs text-fg-muted">
        Looking for a document you already uploaded?{" "}
        <Link to="/results" className="text-fg-link underline-offset-4 hover:underline">
          Open the latest result
        </Link>
        .
      </p>
    </section>
  );
}

export default UploadPage;
