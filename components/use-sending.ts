"use client";

import { useCallback, useRef, useState } from "react";

/**
 * One press, one request. A second press on a button whose first request has not been answered yet does nothing:
 * on a slow phone connection a double tap on "+ Add person" used to add the person twice. The guard is a ref, so it
 * holds even for two presses inside one render; `sending` names the button for aria-busy.
 */
export function useSending(): [string | null, <T>(key: string, work: () => Promise<T>) => Promise<T | undefined>] {
  const inFlight = useRef(new Set<string>());
  const [sending, setSending] = useState<string | null>(null);
  const once = useCallback(async <T,>(key: string, work: () => Promise<T>): Promise<T | undefined> => {
    if (inFlight.current.has(key)) return undefined;
    inFlight.current.add(key);
    setSending(key);
    try { return await work(); } finally {
      inFlight.current.delete(key);
      setSending((current) => (current === key ? null : current));
    }
  }, []);
  return [sending, once];
}
