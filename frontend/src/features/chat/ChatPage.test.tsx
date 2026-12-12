import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatPage } from "@/features/chat/ChatPage";
import type { QueryResponse } from "@/types/contracts";

const submitQueryMock = vi.fn();

vi.mock("@/services/chat", async () => {
  const actual = await vi.importActual<typeof import("@/services/chat")>(
    "@/services/chat",
  );
  return {
    ...actual,
    submitQuery: (...args: unknown[]) => submitQueryMock(...args),
  };
});

const ANSWER: QueryResponse = {
  answer: "The vendor delivers every shipment within four business days.",
  domain: "finance",
  confidence: 0.69,
  status: "success",
  agent: "supervisor",
  sources: [
    {
      doc: "delivery_agreement.txt",
      chunk_id: "2",
      score: 0.31,
      doc_id: "doc-1",
      origin: "upload",
      record: { filename: "delivery_agreement.txt", doc_type: "generic" },
    },
  ],
};

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/chat"]}>
      <ChatPage useMock={false} />
    </MemoryRouter>,
  );
}

afterEach(() => {
  submitQueryMock.mockReset();
});

describe("ChatPage", () => {
  it("offers example questions and a composer", () => {
    renderPage();
    expect(screen.getByRole("button", { name: /What is the annual leave policy/ })).toBeTruthy();
    expect(screen.getByLabelText("Your question")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Ask/ })).toBeTruthy();
  });

  it("asks the question, shows the answer with its sources and confidence", async () => {
    submitQueryMock.mockResolvedValue(ANSWER);
    renderPage();

    fireEvent.change(screen.getByLabelText("Your question"), {
      target: { value: "How many days does the vendor have?" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Ask/ }));

    await waitFor(() => expect(submitQueryMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("chat-answer")).toBeTruthy();
    expect(screen.getByText(/four business days/)).toBeTruthy();
    expect(screen.getByText(/69% confidence/)).toBeTruthy();
    expect(screen.getByText("delivery_agreement.txt")).toBeTruthy();
    expect(screen.getByText("upload")).toBeTruthy();
  });

  it("sends the question on Enter and scopes it to the chosen department", async () => {
    submitQueryMock.mockResolvedValue(ANSWER);
    renderPage();

    fireEvent.change(screen.getByLabelText("Department scope"), {
      target: { value: "hr" },
    });
    const input = screen.getByLabelText("Your question");
    fireEvent.change(input, { target: { value: "What is the leave policy?" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(submitQueryMock).toHaveBeenCalledWith(
      { question: "What is the leave policy?", domain: "hr" },
      false,
    ));
  });

  it("opens a source into the record behind it", async () => {
    submitQueryMock.mockResolvedValue(ANSWER);
    renderPage();

    fireEvent.change(screen.getByLabelText("Your question"), {
      target: { value: "delivery terms" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Ask/ }));

    const source = await screen.findByText("delivery_agreement.txt");
    source.click();
    expect(await screen.findByText(/filename/)).toBeTruthy();
    expect(screen.getByText(/generic/)).toBeTruthy();
  });

  it("shows a review status without pretending the answer is final", async () => {
    submitQueryMock.mockResolvedValue({
      ...ANSWER,
      status: "requires_review",
      confidence: 0,
      answer: "needs human review: no_document_to_process",
    });
    renderPage();

    fireEvent.change(screen.getByLabelText("Your question"), {
      target: { value: "anything" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Ask/ }));

    expect(await screen.findByText("requires_review")).toBeTruthy();
    expect(screen.getByText(/needs human review/)).toBeTruthy();
  });

  it("surfaces a failed request instead of an empty answer", async () => {
    submitQueryMock.mockRejectedValue({ message: "Missing bearer token", status: 401 });
    renderPage();

    fireEvent.change(screen.getByLabelText("Your question"), {
      target: { value: "anything" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Ask/ }));

    expect(await screen.findByText(/Missing bearer token/)).toBeTruthy();
  });
});
