import { CornerDownLeft, MessageSquare, Send, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { submitQuery } from "@/services/chat";
import type { NormalizedApiError, QueryResponse, QuerySource } from "@/types/contracts";

const EXAMPLE_QUESTIONS = [
  "What is the annual leave policy?",
  "How many business days does the vendor have to deliver?",
  "What is the total amount due on invoice INV-2026-0142?",
  "Who owns contract CT-2026-114?",
] as const;

const DOMAINS = [
  { value: "", label: "All departments" },
  { value: "company", label: "Company" },
  { value: "finance", label: "Finance" },
  { value: "hr", label: "HR" },
] as const;

interface Turn {
  readonly id: string;
  readonly question: string;
  readonly response?: QueryResponse;
  readonly error?: string;
}

function statusTone(status: string | undefined): "success" | "warning" | "error" {
  if (status === "success") return "success";
  if (status === "requires_review") return "warning";
  return "error";
}

function SourceRow({ source }: { readonly source: QuerySource }) {
  const [isOpen, setIsOpen] = useState(false);
  const record = source.record;
  return (
    <li className="rounded-md border border-border-token-subtle bg-surface-subtle">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left focus-visible:ring-2 focus-visible:ring-border-token-focus-light focus-visible:outline-none"
      >
        <span className="min-w-0 truncate font-sans text-[13px] text-fg-primary">
          {source.doc}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {source.origin && <Badge variant="neutral">{source.origin}</Badge>}
          <span className="font-mono text-xs text-fg-muted">
            {source.score.toFixed(3)}
          </span>
        </span>
      </button>
      {isOpen && (
        <div className="border-t border-border-token-subtle px-3 py-2">
          {record ? (
            <dl className="flex flex-col gap-1">
              {Object.entries(record)
                .filter(([, value]) => value !== null && value !== "" && value !== undefined)
                .map(([key, value]) => (
                  <div key={key} className="flex gap-2 font-sans text-xs">
                    <dt className="w-32 shrink-0 text-fg-muted">
                      {key.replace(/_/g, " ")}
                    </dt>
                    <dd className="min-w-0 break-words text-fg-primary">
                      {typeof value === "object" ? JSON.stringify(value) : String(value)}
                    </dd>
                  </div>
                ))}
            </dl>
          ) : (
            <p className="font-sans text-xs text-fg-muted">
              chunk {source.chunk_id}
              {source.doc_id ? ` · document ${source.doc_id}` : ""}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

export interface ChatPageProps {
  readonly useMock?: boolean;
}

export function ChatPage({ useMock = false }: ChatPageProps = {}) {
  const [question, setQuestion] = useState("");
  const [domain, setDomain] = useState<string>("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [isAsking, setIsAsking] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const node = endRef.current;
    // jsdom has no scrollIntoView, and a missing scroll is not worth a crash.
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [turns, isAsking]);

  const ask = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isAsking) return;
    const id = `turn-${Date.now()}`;
    setTurns((current) => [...current, { id, question: trimmed }]);
    setQuestion("");
    setIsAsking(true);
    try {
      const response = await submitQuery(
        { question: trimmed, ...(domain ? { domain } : {}) },
        useMock,
      );
      setTurns((current) =>
        current.map((turn) => (turn.id === id ? { ...turn, response } : turn)),
      );
    } catch (caught) {
      const normalized = caught as NormalizedApiError;
      setTurns((current) =>
        current.map((turn) =>
          turn.id === id
            ? { ...turn, error: normalized?.message ?? "The question could not be answered." }
            : turn,
        ),
      );
    } finally {
      setIsAsking(false);
      inputRef.current?.focus();
    }
  };

  return (
    <section className="flex flex-col gap-6">
      <header>
        <span className="font-sans text-xs font-semibold tracking-wider text-fg-muted uppercase">
          Company memory
        </span>
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-fg-primary md:text-[28px]">
          AI Chat Assistant
        </h1>
        <p className="mt-1 max-w-2xl font-sans text-sm text-fg-secondary">
          Ask about anything the company has stored: policies, contracts, invoices, candidates.
          Every answer lists the sources it came from, and a source opens into the record itself.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Conversation</CardTitle>
          <CardDescription>
            Answers are limited to what is indexed and allowed at your clearance level.
          </CardDescription>
        </CardHeader>

        <div className="flex flex-col gap-4 px-6 pb-6" data-testid="chat-thread">
          {turns.length === 0 && (
            <div className="flex flex-col gap-3 rounded-md border border-border-token-subtle bg-surface-subtle p-4">
              <div className="flex items-center gap-2">
                <Sparkles aria-hidden="true" className="h-4 w-4 text-fg-muted" />
                <p className="font-sans text-sm text-fg-primary">
                  Ask a first question, or start from one of these
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {EXAMPLE_QUESTIONS.map((example) => (
                  <Button
                    key={example}
                    variant="outline"
                    size="sm"
                    onClick={() => void ask(example)}
                  >
                    {example}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {turns.map((turn) => (
            <article key={turn.id} className="flex flex-col gap-2">
              <p className="self-end rounded-lg bg-navy-900 px-3 py-2 font-sans text-sm text-fg-inverse">
                {turn.question}
              </p>

              {turn.error && (
                <Alert variant="error" title="No answer">
                  {turn.error}
                </Alert>
              )}

              {turn.response && (
                <div
                  className="flex flex-col gap-2 rounded-lg border border-border-token-subtle bg-surface-card p-3"
                  data-testid="chat-answer"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={statusTone(turn.response.status)}>
                      {turn.response.status ?? "answer"}
                    </Badge>
                    <Badge variant="neutral">{turn.response.domain}</Badge>
                    <span className="font-sans text-xs text-fg-muted">
                      {Math.round(turn.response.confidence * 100)}% confidence
                      {turn.response.agent ? ` · ${turn.response.agent}` : ""}
                      {typeof turn.response.execution_time_ms === "number"
                        ? ` · ${turn.response.execution_time_ms} ms`
                        : ""}
                    </span>
                  </div>
                  <p className="font-sans text-sm leading-relaxed whitespace-pre-wrap text-fg-primary">
                    {turn.response.answer || "No answer text came back."}
                  </p>
                  {turn.response.sources.length > 0 && (
                    <div>
                      <p className="mb-1 font-sans text-xs font-medium tracking-wide text-fg-muted uppercase">
                        Sources
                      </p>
                      <ul className="flex flex-col gap-1">
                        {turn.response.sources.map((source, index) => (
                          <SourceRow key={`${source.doc}-${source.chunk_id}-${index}`} source={source} />
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {!turn.response && !turn.error && (
                <p className="font-sans text-sm text-fg-muted" aria-live="polite">
                  Searching the company memory…
                </p>
              )}
            </article>
          ))}
          <div ref={endRef} />
        </div>

        <div className="border-t border-border-token-subtle px-6 py-4">
          <label htmlFor="chat-question" className="sr-only">
            Your question
          </label>
          <textarea
            id="chat-question"
            ref={inputRef}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void ask(question);
              }
            }}
            rows={2}
            placeholder="Ask about a policy, a contract, an invoice…"
            className="w-full resize-none rounded-md border border-border-token-input bg-surface-input px-3 py-2 font-sans text-sm text-fg-primary placeholder:text-fg-muted focus-visible:ring-2 focus-visible:ring-border-token-focus-light focus-visible:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 font-sans text-xs text-fg-secondary">
              <span>Scope</span>
              <select
                value={domain}
                onChange={(event) => setDomain(event.target.value)}
                className="rounded-md border border-border-token-input bg-surface-input px-2 py-1 font-sans text-xs text-fg-primary"
                aria-label="Department scope"
              >
                {DOMAINS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <span className="hidden items-center gap-1 font-sans text-xs text-fg-muted sm:flex">
                <CornerDownLeft aria-hidden="true" className="h-3 w-3" /> to send
              </span>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void ask(question)}
                disabled={isAsking || question.trim().length === 0}
              >
                <Send aria-hidden="true" className="h-4 w-4" />
                {isAsking ? "Asking…" : "Ask"}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <Card variant="subtle">
        <div className="flex flex-wrap items-center gap-3 px-6 py-4">
          <MessageSquare aria-hidden="true" className="h-4 w-4 text-fg-muted" />
          <p className="font-sans text-xs text-fg-secondary">
            Answers come only from stored documents and records. When nothing relevant is found the
            assistant says so instead of guessing.{" "}
            <Link to="/upload" className="text-fg-link underline-offset-4 hover:underline">
              Add a document
            </Link>{" "}
            to widen what it can answer.
          </p>
        </div>
      </Card>
    </section>
  );
}

export default ChatPage;
