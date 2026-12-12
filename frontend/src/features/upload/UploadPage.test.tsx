import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultContext, type ResultContextValue } from "@/context/result-context";
import { UploadPage, validateFile } from "@/features/upload/UploadPage";
import type { AgentResponse } from "@/types/contracts";

const uploadDocumentMock = vi.fn();

vi.mock("@/services/documents", async () => {
  const actual = await vi.importActual<typeof import("@/services/documents")>(
    "@/services/documents",
  );
  return {
    ...actual,
    uploadDocument: (...args: unknown[]) => uploadDocumentMock(...args),
  };
});

const RESPONSE: AgentResponse = {
  document_id: "doc-1",
  document_type: "invoice",
  agent: "finance",
  result: { invoice_number: "INV-1" },
  validation: { needs_review: false },
  confidence: 0.92,
};

function renderPage(setLatestResult = vi.fn()) {
  const value: ResultContextValue = {
    latestResult: null,
    previewUrl: null,
    setLatestResult,
    clearResult: vi.fn(),
  };
  render(
    <MemoryRouter initialEntries={["/upload"]}>
      <ResultContext.Provider value={value}>
        <Routes>
          <Route path="/upload" element={<UploadPage useMock={false} />} />
          <Route path="/results" element={<h1>Results screen</h1>} />
        </Routes>
      </ResultContext.Provider>
    </MemoryRouter>,
  );
  return { setLatestResult };
}

function pickFile(name: string, type = "application/pdf", size = 2048) {
  const file = new File(["x".repeat(Math.min(size, 64))], name, { type });
  Object.defineProperty(file, "size", { value: size });
  const input = screen.getByTestId("upload-input");
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

afterEach(() => {
  uploadDocumentMock.mockReset();
});

describe("validateFile", () => {
  it("accepts a supported type inside the size limit", () => {
    const file = new File(["data"], "policy.pdf", { type: "application/pdf" });
    expect(validateFile(file, 10)).toBeNull();
  });

  it("rejects an unsupported extension", () => {
    const file = new File(["data"], "setup.exe");
    expect(validateFile(file, 10)).toMatch(/not a supported file type/);
  });

  it("rejects a file over the limit", () => {
    const file = new File(["data"], "big.pdf");
    Object.defineProperty(file, "size", { value: 11 * 1024 * 1024 });
    expect(validateFile(file, 10)).toMatch(/The limit is 10 MB/);
  });
});

describe("UploadPage", () => {
  it("offers the accepted formats and a keyboard-reachable picker", () => {
    renderPage();
    expect(screen.getByTestId("upload-dropzone").getAttribute("role")).toBe("button");
    expect(screen.getByTestId("upload-dropzone").getAttribute("tabindex")).toBe("0");
    expect(screen.getByTestId("upload-input").getAttribute("accept")).toBe(
      ".pdf,.png,.jpg,.jpeg,.tif,.tiff,.txt,.docx",
    );
  });

  it("refuses an unsupported file before calling the server", () => {
    renderPage();
    pickFile("installer.exe", "application/octet-stream");
    expect(screen.getByRole("alert").textContent).toMatch(/not a supported file type/);
    expect(uploadDocumentMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("selected-file")).toBeNull();
  });

  it("uploads a valid file and reports what the index did with it", async () => {
    const { setLatestResult } = renderPage();
    uploadDocumentMock.mockImplementation(async (_file, options) => {
      options?.onUploadProgress?.(60);
      options?.onSummary?.({
        chunkCount: 4,
        indexed: true,
        indexBackend: "qdrant",
        embedder: "hashing",
        indexError: "",
        needsReview: false,
        reviewReasons: [],
      });
      return RESPONSE;
    });

    pickFile("invoice.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));

    await waitFor(() => expect(uploadDocumentMock).toHaveBeenCalledTimes(1));
    const success = await screen.findByTestId("upload-success");
    expect(success.textContent).toMatch(/4 chunks indexed with hashing in qdrant/);
    expect(setLatestResult).toHaveBeenCalledWith(RESPONSE, expect.any(File));
  });

  it("warns when the extraction needs a person to confirm it", async () => {
    renderPage();
    uploadDocumentMock.mockImplementation(async (_file, options) => {
      options?.onSummary?.({
        chunkCount: 2,
        indexed: true,
        indexBackend: "local",
        embedder: "hashing",
        indexError: "",
        needsReview: true,
        reviewReasons: ["low_confidence"],
      });
      return { ...RESPONSE, validation: { needs_review: true }, confidence: 0.41 };
    });

    pickFile("scan.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));

    expect(await screen.findByText(/Flagged for review/)).toBeTruthy();
    expect(screen.getByText(/below the review threshold/)).toBeTruthy();
  });

  it("says so when the document was stored but indexing failed", async () => {
    renderPage();
    uploadDocumentMock.mockImplementation(async (_file, options) => {
      options?.onSummary?.({
        chunkCount: 0,
        indexed: false,
        indexBackend: "local",
        embedder: "hashing",
        indexError: "RuntimeError: index unavailable",
        needsReview: false,
        reviewReasons: [],
      });
      return RESPONSE;
    });

    pickFile("policy.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));

    expect(await screen.findByText(/index unavailable/)).toBeTruthy();
  });

  it("shows the server's message when the upload fails", async () => {
    renderPage();
    uploadDocumentMock.mockRejectedValue({
      message: "File type '.exe' is not supported",
      status: 415,
      code: "UNSUPPORTED_FILE",
    });

    pickFile("policy.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/not supported/);
    expect(screen.queryByTestId("upload-success")).toBeNull();
  });

  it("navigates to the results screen after a successful upload", async () => {
    renderPage();
    uploadDocumentMock.mockImplementation(async (_file, options) => {
      options?.onSummary?.({
        chunkCount: 1,
        indexed: true,
        indexBackend: "local",
        embedder: "hashing",
        indexError: "",
        needsReview: false,
        reviewReasons: [],
      });
      return RESPONSE;
    });

    pickFile("policy.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));
    fireEvent.click(await screen.findByRole("button", { name: /View results/ }));

    expect(await screen.findByText("Results screen")).toBeTruthy();
  });
});
