"use client";

import { useCallback, useRef, useState } from "react";

/**
 * One press, one request. A second press on a button whose first request has not been answered yet does nothing:
 * on a slow phone connection a double tap on "+ Add person" used to add the person twice. The guard is a ref, so it
 * holds even for two presses inside one render. `sending` holds every button with a request out, for its "Saving…"
 * label and aria-busy; the button stays enabled, so it keeps keyboard focus. The request itself always ends
 * (components/customer-fetch.ts gives up after a time limit), so a button never stays in this state for good.
 */
export function useSending(): [ReadonlySet<string>, <T>(key: string, work: () => Promise<T>) => Promise<T | undefined>] {
  const inFlight = useRef(new Set<string>());
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set());
  const once = useCallback(async <T,>(key: string, work: () => Promise<T>): Promise<T | undefined> => {
    if (inFlight.current.has(key)) return undefined;
    inFlight.current.add(key);
    setSending(new Set(inFlight.current));
    try { return await work(); } finally {
      inFlight.current.delete(key);
      setSending(new Set(inFlight.current));
    }
  }, []);
  return [sending, once];
}
