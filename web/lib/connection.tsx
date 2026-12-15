"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { API_BASE, ApiHttpError, type HealthResponse } from "./api";
import type { Source } from "./adapter";

export type ConnectionStatus = "connecting" | "live" | "mock";

const FORCE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === "true";
const HEALTH_TIMEOUT_MS = 8000;
const POLL_MS = 20000;
/** Six attempts; delays before attempts 2–6 sum to 52s plus per-try timeout ≈ 60s. */
const BACKOFF_MS = [0, 2000, 4000, 8000, 16000, 22000];

async function probeHealth(): Promise<HealthResponse> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/health`, { cache: "no-store", signal: controller.signal });
    if (!res.ok) {
      throw new ApiHttpError(`HTTP ${res.status}`);
    }
    return (await res.json()) as HealthResponse;
  } catch (err) {
    if (err instanceof ApiHttpError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error(`Health check timed out after ${HEALTH_TIMEOUT_MS / 1000}s (${API_BASE})`);
    }
    throw err instanceof Error ? err : new Error(`API unreachable (${API_BASE})`);
  } finally {
    window.clearTimeout(timeout);
  }
}

export interface ApiConnectionValue {
  status: ConnectionStatus;
  source: Source;
  error?: string;
}

const ApiConnectionContext = createContext<ApiConnectionValue>({
  status: "connecting",
  source: "mock",
});

export function ApiConnectionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ConnectionStatus>(FORCE_MOCK ? "mock" : "connecting");
  const [error, setError] = useState<string | undefined>(
    FORCE_MOCK ? "NEXT_PUBLIC_USE_MOCK=true" : undefined,
  );
  const cancelled = useRef(false);

  useEffect(() => {
    if (FORCE_MOCK) return;
    cancelled.current = false;
    let timer: number | undefined;

    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, ms);
      });

    const retryUntilLive = async (): Promise<boolean> => {
      setStatus("connecting");
      let lastReason = `API unreachable (${API_BASE})`;
      for (let i = 0; i < BACKOFF_MS.length; i += 1) {
        if (cancelled.current) return false;
        if (BACKOFF_MS[i] > 0) await wait(BACKOFF_MS[i]);
        if (cancelled.current) return false;
        try {
          await probeHealth();
          if (cancelled.current) return false;
          setStatus("live");
          setError(undefined);
          return true;
        } catch (err) {
          lastReason = err instanceof Error ? err.message : `API unreachable (${API_BASE})`;
        }
      }
      setStatus("mock");
      setError(lastReason);
      return false;
    };

    const loop = async () => {
      const ok = await retryUntilLive();
      let currentStatus: ConnectionStatus = ok ? "live" : "mock";
      while (!cancelled.current) {
        await wait(POLL_MS);
        if (cancelled.current) return;
        try {
          await probeHealth();
          if (cancelled.current) return;
          currentStatus = "live";
          setStatus("live");
          setError(undefined);
        } catch (err) {
          if (cancelled.current) return;
          const reason = err instanceof Error ? err.message : `API unreachable (${API_BASE})`;
          if (currentStatus === "live") {
            // One quick retry before declaring the live backend unreachable, avoiding
            // a 60s CONNECTING stall or endless CONNECTING <-> MOCK flapping.
            await wait(2000);
            if (cancelled.current) return;
            try {
              await probeHealth();
              if (cancelled.current) return;
              currentStatus = "live";
              setStatus("live");
              setError(undefined);
              continue;
            } catch (retryErr) {
              if (cancelled.current) return;
              currentStatus = "mock";
              setStatus("mock");
              setError(retryErr instanceof Error ? retryErr.message : reason);
              continue;
            }
          }
          currentStatus = "mock";
          setStatus("mock");
          setError(reason);
        }
      }
    };

    void loop();
    return () => {
      cancelled.current = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  const source: Source = status === "live" ? "live" : "mock";
  return (
    <ApiConnectionContext.Provider value={{ status, source, error }}>{children}</ApiConnectionContext.Provider>
  );
}

export function useApiConnection(): ApiConnectionValue {
  return useContext(ApiConnectionContext);
}
