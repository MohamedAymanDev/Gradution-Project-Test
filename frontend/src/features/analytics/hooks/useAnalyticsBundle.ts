import { useCallback, useEffect, useState } from "react";
import {
  loadAllAnalyticsSnapshots,
  type AnalyticsBundle,
  type LoadAnalyticsOptions,
} from "../services/analyticsLoader";

export type AnalyticsBundleHookState =
  | {
      readonly status: "loading";
      readonly bundle: null;
      readonly reload: () => void;
    }
  | {
      readonly status: "ready";
      readonly bundle: AnalyticsBundle;
      readonly reload: () => void;
    };

interface ResolvedSnapshotTick {
  readonly tick: number;
  readonly bundle: AnalyticsBundle;
}

/**
 * Loads all three Phase 1 analytics snapshots (`finance`, `email`, `hr`) independently.
 * - Uses `AbortController` so unmounts or rapid `reload()` invocations cancel stale fetches.
 * - Derives `"loading"` cleanly from request tick comparison (no synchronous `setState` in `useEffect`).
 */
export function useAnalyticsBundle(
  options?: Omit<LoadAnalyticsOptions, "signal">,
): AnalyticsBundleHookState {
  const baseUrl = options?.baseUrl;
  const fetchFn = options?.fetchFn;

  const [requestTick, setRequestTick] = useState(0);
  const [resolved, setResolved] = useState<ResolvedSnapshotTick | null>(null);

  const reload = useCallback(() => {
    setRequestTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    void loadAllAnalyticsSnapshots({
      baseUrl,
      fetchFn,
      signal: controller.signal,
    }).then((nextBundle) => {
      if (!controller.signal.aborted) {
        setResolved({ tick: requestTick, bundle: nextBundle });
      }
    });

    return () => {
      controller.abort();
    };
  }, [baseUrl, fetchFn, requestTick]);

  if (resolved === null || resolved.tick !== requestTick) {
    return {
      status: "loading",
      bundle: null,
      reload,
    };
  }

  return {
    status: "ready",
    bundle: resolved.bundle,
    reload,
  };
}
