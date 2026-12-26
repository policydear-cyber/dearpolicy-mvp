"use client";

import { useEffect, useState } from "react";
import { lastHouseholdOpened } from "@/components/device-memory";

/** Someone in two households opened the other one in another tab. This page went on showing the first household's people
 * and cover, with nothing to say so. `shown` is the household that was open when this page loaded, and `before` the one
 * noted as opened when the page asked for it. The person chooses when to change over, so nothing they typed here is lost. */
export function OpenedElsewhere({ shown, before }: { shown: { id: string; name: string }; before: string | null }) {
  const [elsewhere, setElsewhere] = useState(false);
  useEffect(() => {
    // Only one opened after this page asked counts: an older note may be about a household that has gone since.
    const look = () => {
      const now = lastHouseholdOpened();
      if (now) setElsewhere(now !== before && now !== shown.id);
    };
    // One opened while the answer was on its way.
    look();
    // "storage" is another tab's change; a phone may not deliver it to a tab it had put to sleep, so look on return too.
    window.addEventListener("storage", look);
    window.addEventListener("pageshow", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("storage", look);
      window.removeEventListener("pageshow", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [shown.id, before]);
  if (!elsewhere) return null;
  // Without the rest of the address: a person or document named there belongs to the household shown before.
  const change = () => window.location.assign(window.location.pathname);
  return (
    <div className="alert signed-out-notice" role="alert" data-testid="opened-elsewhere">
      <span><strong>You opened another household in another tab.</strong> This page still shows {shown.name ? <>&ldquo;{shown.name}&rdquo;</> : "the one from before"}.</span>
      <button type="button" className="button secondary" onClick={change}>Show the one open now</button>
    </div>
  );
}
