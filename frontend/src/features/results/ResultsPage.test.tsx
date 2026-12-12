import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultContext, type ResultContextValue } from "@/context/result-context";
import { ResultsPage } from "@/features/results/ResultsPage";
import type { AgentResponse } from "@/types/contracts";

const fetchDocumentDetailMock = vi.fn();
const listDocumentsMock = vi.fn();

vi.mock("@/services/documents", async () => {
  const actual = await vi.importActual<typeof import("@/services/documents")>(
    "@/services/documents",
  );
  return {
    ...actual,
    fetchDocumentDetail: (...args: unknown[]) => fetchDocumentDetailMock(...args),
    listDocuments: (...args: unknown[]) => listDocumentsMock(...args),
  };
});

const RESULT: AgentResponse = {
  document_id: "doc-1",
  document_type: "invoice",
  agent: "finance",
  result: {
    invoice_number: "INV-2026-0142",
    total_amount: 1368,
    chunk_count: 4,
    indexed: true,
    index_backend: "qdrant",
    embedder: "bge-m3",
  },
  validation: { needs_review: false },
  confidence: 0.93,
};

const DETAIL = {
  id: "doc-1",
  filename: "invoice_2026_0142.txt",
  docType: "invoice",
  department: "finance",
  domain: "finance",
  classificationLevel: 2,
  confidenceScore: 0.93,
  structuredData: { invoice_number: "INV-2026-0142", total_amount: 1368 },
  extractedText: "Invoice ...",
  chunkCount: 2,
  indexed: true,
  createdAt: "2026-12-12T10:00:00Z",
  chunks: [
    { chunkId: 0, text: "Record: invoice (invoice)", domain: "finance", classificationLevel: 2, origin: "upload" },
    { chunkId: 1, text: "Total amount due: 1,368.00 USD", domain: "finance", classificationLevel: 2, origin: "upload" },
  ],
};

function renderPage(result: AgentResponse | null) {
  const value: ResultContextValue = {
    latestResult: result,
    previewUrl: null,
    setLatestResult: vi.fn(),
    clearResult: vi.fn(),
  };
  render(
    <MemoryRouter initialEntries={["/results"]}>
      <ResultContext.Provider value={value}>
        <ResultsPage useMock={false} />
      </ResultContext.Provider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  fetchDocumentDetailMock.mockReset();
  listDocumentsMock.mockReset();
});

describe("ResultsPage", () => {
  it("invites an upload when nothing has been processed", () => {
    listDocumentsMock.mockResolvedValue([]);
    renderPage(null);
    expect(screen.getByText(/No document has been processed in this session/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Upload a document/ })).toBeTruthy();
  });

  it("shows the extracted fields and the chunks retrieval can see", async () => {
    listDocumentsMock.mockResolvedValue([]);
    fetchDocumentDetailMock.mockResolvedValue(DETAIL);
    renderPage(RESULT);

    await waitFor(() => expect(fetchDocumentDetailMock).toHaveBeenCalledWith("doc-1"));
    expect(await screen.findByText(/INV-2026-0142/)).toBeTruthy();
    expect(screen.getByText("Total amount due: 1,368.00 USD")).toBeTruthy();
    expect(screen.getByText(/2 chunks/)).toBeTruthy();
    expect(screen.getByText("Searchable")).toBeTruthy();
    expect(screen.getByText(/93% confidence/)).toBeTruthy();
  });

  it("warns when the extraction is below the review threshold", async () => {
    listDocumentsMock.mockResolvedValue([]);
    fetchDocumentDetailMock.mockResolvedValue({ ...DETAIL, confidenceScore: 0.41 });
    renderPage({ ...RESULT, confidence: 0.41, validation: { needs_review: true } });

    expect(await screen.findByText(/Flagged for review/)).toBeTruthy();
    expect(screen.getByText(/below the review threshold/)).toBeTruthy();
  });

  it("says a stored document is not searchable when indexing did not run", async () => {
    listDocumentsMock.mockResolvedValue([]);
    fetchDocumentDetailMock.mockResolvedValue({
      ...DETAIL,
      indexed: false,
      chunkCount: 0,
      chunks: [],
    });
    renderPage({ ...RESULT, result: { ...RESULT.result, indexed: false, chunk_count: 0 } });

    expect(await screen.findByText("Not searchable yet")).toBeTruthy();
    expect(screen.getByText(/stored but not indexed/)).toBeTruthy();
  });

  it("lists the documents the user can see and opens the one clicked", async () => {
    listDocumentsMock.mockResolvedValue([
      {
        id: "doc-1",
        filename: "invoice_2026_0142.txt",
        docType: "invoice",
        department: "finance",
        classificationLevel: 2,
        confidenceScore: 0.93,
        chunkCount: 2,
        indexed: true,
        createdAt: "2026-12-12T10:00:00Z",
      },
      {
        id: "doc-2",
        filename: "delivery_agreement.txt",
        docType: "generic",
        department: "finance",
        classificationLevel: 2,
        confidenceScore: 0.8,
        chunkCount: 4,
        indexed: true,
        createdAt: "2026-12-12T09:00:00Z",
      },
    ]);
    fetchDocumentDetailMock.mockResolvedValue(DETAIL);
    renderPage(RESULT);

    const other = await screen.findByText("delivery_agreement.txt");
    other.click();
    await waitFor(() => expect(fetchDocumentDetailMock).toHaveBeenLastCalledWith("doc-2"));
  });

  it("surfaces a failed detail load instead of showing an empty page", async () => {
    listDocumentsMock.mockResolvedValue([]);
    fetchDocumentDetailMock.mockRejectedValue({ message: "This document is above your clearance level" });
    renderPage(RESULT);

    expect(await screen.findByText(/above your clearance level/)).toBeTruthy();
  });
});
