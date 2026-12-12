import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import emailSnapshotRaw from "../../../../public/data/email-analytics.json?raw";
import financeSnapshotRaw from "../../../../public/data/finance-analytics.json?raw";
import hrSnapshotRaw from "../../../../public/data/hr-analytics.json?raw";
import { useAnalyticsBundle } from "./useAnalyticsBundle";

afterEach(() => {
  cleanup();
});

function createMockSnapshotFetch(options?: { failHrOnce?: boolean }) {
  let hrCalls = 0;
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const url = String(input);
    if (url.endsWith("/finance-analytics.json")) {
      return new Response(financeSnapshotRaw, { status: 200 });
    }
    if (url.endsWith("/email-analytics.json")) {
      return new Response(emailSnapshotRaw, { status: 200 });
    }
    if (url.endsWith("/hr-analytics.json")) {
      hrCalls += 1;
      if (options?.failHrOnce && hrCalls === 1) {
        return new Response("Service Unavailable", { status: 503 });
      }
      return new Response(hrSnapshotRaw, { status: 200 });
    }
    return new Response("Not Found", { status: 404 });
  }) as unknown as typeof fetch;
}

describe("useAnalyticsBundle", () => {
  it("starts in loading state and resolves all three validated snapshots", async () => {
    const fetchFn = createMockSnapshotFetch();
    const { result } = renderHook(() =>
      useAnalyticsBundle({ baseUrl: "/data", fetchFn }),
    );

    expect(result.current.status).toBe("loading");
    expect(result.current.bundle).toBeNull();

    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    expect(result.current.bundle?.finance.status).toBe("ready");
    expect(result.current.bundle?.email.status).toBe("ready");
    expect(result.current.bundle?.hr.status).toBe("ready");
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("supports reload() to recover from a transient department snapshot failure", async () => {
    const fetchFn = createMockSnapshotFetch({ failHrOnce: true });
    const { result } = renderHook(() =>
      useAnalyticsBundle({ baseUrl: "/data", fetchFn }),
    );

    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    expect(result.current.bundle?.hr.status).toBe("error");
    expect(result.current.bundle?.finance.status).toBe("ready");

    act(() => {
      result.current.reload();
    });
    expect(result.current.status).toBe("loading");

    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });
    expect(result.current.bundle?.hr.status).toBe("ready");
    expect(fetchFn).toHaveBeenCalledTimes(6);
  });

  it("aborts in-flight snapshot requests cleanly on unmount", () => {
    const signals: AbortSignal[] = [];
    const pendingFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.signal) {
          signals.push(init.signal);
        }
        return new Promise<Response>(() => {
          // Intentionally unresolved before unmount
        });
      },
    ) as unknown as typeof fetch;

    const { unmount } = renderHook(() =>
      useAnalyticsBundle({ baseUrl: "/data", fetchFn: pendingFetch }),
    );

    expect(signals.length).toBe(3);
    expect(signals.every((s) => !s.aborted)).toBe(true);

    unmount();

    expect(signals.every((s) => s.aborted)).toBe(true);
  });
});
