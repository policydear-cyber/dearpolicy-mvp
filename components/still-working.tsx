"use client";

import { useEffect, useState } from "react";

/** How long a button can say "Sending…" before the wait needs a word. */
const SLOW_AFTER_MS = 10_000;

/** Said under a form whose request may take up to two minutes (one that emails a link): after ten seconds with only the
 * button's own label, people took it for stuck and left or pressed again (Test engineer, PR 1437). */
export function StillWorking({ busy }: { busy: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [busy]);
  // The live region is there from the start, so a screen reader announces the line when it arrives.
  return <div role="status" data-testid="still-working">{busy && slow ? <p className="field-hint">Still working. On a slow connection this can take up to two minutes, so please keep this page open.</p> : null}</div>;
}
