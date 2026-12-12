import { createContext, useContext } from "react";
import type { AgentResponse } from "@/types/contracts";

export interface ResultContextValue {
  readonly latestResult: AgentResponse | null;
  readonly previewUrl: string | null;
  readonly setLatestResult: (
    response: AgentResponse,
    previewFile?: File | Blob | null,
  ) => void;
  readonly clearResult: () => void;
}

export const ResultContext = createContext<ResultContextValue | null>(null);

export function useResult(): ResultContextValue {
  const context = useContext(ResultContext);
  if (!context) {
    throw new Error("useResult must be used within a ResultProvider.");
  }
  return context;
}
