import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { z } from "zod";
import { useAuth } from "@/context/auth-context";
import {
  ResultContext,
  type ResultContextValue,
} from "@/context/result-context";
import { AgentResponseSchema, type AgentResponse } from "@/types/contracts";

export const RESULT_SESSION_STORAGE_KEY = "agentica.latest.result";

const StoredResultRecordSchema = z.object({
  ownerUserId: z.string().min(1),
  response: AgentResponseSchema,
});

// sessionStorage can throw (storage disabled, quota exceeded, sandboxed iframe).
// Persistence is best-effort: a storage failure must never break the in-memory
// result or leave the provider in a half-updated state.
function removeStoredResult(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(RESULT_SESSION_STORAGE_KEY);
  } catch {
    // ignore: nothing to purge if storage is unavailable
  }
}

function readStoredResultForUser(userId: string | null): AgentResponse | null {
  if (typeof window === "undefined") {
    return null;
  }
  if (!userId) {
    removeStoredResult();
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(RESULT_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = StoredResultRecordSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.ownerUserId !== userId) {
      removeStoredResult();
      return null;
    }
    return parsed.data.response;
  } catch {
    removeStoredResult();
    return null;
  }
}

function writeStoredResultForUser(
  userId: string | null,
  response: AgentResponse | null,
): void {
  if (typeof window === "undefined") {
    return;
  }
  if (!userId || !response) {
    removeStoredResult();
    return;
  }
  try {
    window.sessionStorage.setItem(
      RESULT_SESSION_STORAGE_KEY,
      JSON.stringify({
        ownerUserId: userId,
        response,
      }),
    );
  } catch {
    // Quota/disabled storage: keep the in-memory result, skip persistence.
    removeStoredResult();
  }
}

function revokeObjectUrlSafely(url: string | null): void {
  if (
    url &&
    typeof URL !== "undefined" &&
    typeof URL.revokeObjectURL === "function"
  ) {
    URL.revokeObjectURL(url);
  }
}

interface ScopedResultState {
  readonly ownerUserId: string | null;
  readonly response: AgentResponse | null;
  readonly previewUrl: string | null;
}

export function ResultProvider({ children }: { readonly children: ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const activeUserId = isAuthenticated && user ? user.id : null;

  const [resultState, setResultState] = useState<ScopedResultState>(() => ({
    ownerUserId: activeUserId,
    response: readStoredResultForUser(activeUserId),
    previewUrl: null,
  }));

  const previewUrlRef = useRef<string | null>(null);
  const previousUserIdRef = useRef<string | null>(activeUserId);

  // Synchronously reconcile user transitions during React commit BEFORE passive observers
  // or subsequent user interactions can race a pending login/account-switch transition.
  useLayoutEffect(() => {
    const prevUserId = previousUserIdRef.current;
    if (prevUserId !== activeUserId) {
      previousUserIdRef.current = activeUserId;

      revokeObjectUrlSafely(previewUrlRef.current);
      previewUrlRef.current = null;

      if (
        !activeUserId ||
        (prevUserId !== null && prevUserId !== activeUserId)
      ) {
        writeStoredResultForUser(null, null);
        setResultState({
          ownerUserId: activeUserId,
          response: null,
          previewUrl: null,
        });
      } else {
        setResultState({
          ownerUserId: activeUserId,
          response: readStoredResultForUser(activeUserId),
          previewUrl: null,
        });
      }
    }
  }, [activeUserId]);

  // Revoke any active object URL when ResultProvider unmounts
  useEffect(() => {
    return () => {
      revokeObjectUrlSafely(previewUrlRef.current);
      previewUrlRef.current = null;
    };
  }, []);

  const setLatestResult = useCallback(
    (response: AgentResponse, previewFile?: File | Blob | null) => {
      if (!activeUserId) {
        return;
      }
      const validResponse = AgentResponseSchema.parse(response);

      revokeObjectUrlSafely(previewUrlRef.current);
      const nextPreviewUrl =
        previewFile &&
        typeof URL !== "undefined" &&
        typeof URL.createObjectURL === "function"
          ? URL.createObjectURL(previewFile)
          : null;

      previousUserIdRef.current = activeUserId;
      previewUrlRef.current = nextPreviewUrl;

      writeStoredResultForUser(activeUserId, validResponse);
      setResultState({
        ownerUserId: activeUserId,
        response: validResponse,
        previewUrl: nextPreviewUrl,
      });
    },
    [activeUserId],
  );

  const clearResult = useCallback(() => {
    previousUserIdRef.current = activeUserId;
    revokeObjectUrlSafely(previewUrlRef.current);
    previewUrlRef.current = null;
    writeStoredResultForUser(null, null);
    setResultState({
      ownerUserId: activeUserId,
      response: null,
      previewUrl: null,
    });
  }, [activeUserId]);

  // Immediate synchronous guard so stale state is never exposed for even a single render frame
  const visibleResult =
    activeUserId && resultState.ownerUserId === activeUserId
      ? resultState.response
      : null;
  const visiblePreviewUrl =
    activeUserId && resultState.ownerUserId === activeUserId
      ? resultState.previewUrl
      : null;

  const value = useMemo<ResultContextValue>(
    () => ({
      latestResult: visibleResult,
      previewUrl: visiblePreviewUrl,
      setLatestResult,
      clearResult,
    }),
    [visibleResult, visiblePreviewUrl, setLatestResult, clearResult],
  );

  return (
    <ResultContext.Provider value={value}>{children}</ResultContext.Provider>
  );
}
