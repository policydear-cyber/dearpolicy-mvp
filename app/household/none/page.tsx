"use client";
import { useEffect, useState } from "react";
import { send } from "@/components/customer-fetch";
import { StartHousehold } from "@/components/start-household";
import { hasNoHousehold } from "@/components/no-household";

/** Where every household page sends someone who is signed in but in no household (components/no-household.ts): they
 * deleted theirs earlier, or were removed from the only one they had. Each page used to say its list "couldn't be
 * loaded, refresh in a moment", which refreshing never fixed (new-household walk, 26 Dec). */
export default function NoHouseholdPage() {
  const [state, setState] = useState<"checking" | "none" | "removed" | "failed">("checking");
  useEffect(() => {
    void (async () => {
      const response = await send("/api/household", { cache: "no-store" });
      const data = await response.json().catch(() => null);
      // They have one after all, for example started in another tab or opened from a bookmark.
      if (response.ok && data?.activeHouseholdId) { window.location.replace("/"); return; }
      // A read that failed says nothing of their household: opened from a bookmark, it told someone with one that they had none.
      setState(!response.ok || !hasNoHousehold(data) ? "failed" : data.lastOpenGone ? "removed" : "none");
    })();
  }, []);
  if (state === "checking") return <div className="page" style={{ maxWidth: 560, paddingTop: 72 }}><p className="muted" role="status">Loading…</p></div>;
  if (state === "failed") return <div className="page" style={{ maxWidth: 560, paddingTop: 72 }}><div className="alert error" role="alert" data-testid="household-load-failed"><strong>Your household couldn&rsquo;t be loaded.</strong><span> Nothing in it has changed. Refresh the page in a moment.</span></div></div>;
  return <StartHousehold testid="household-none" eyebrow="Your household"
    title={state === "removed" ? "You\u2019re no longer in the household you had open here." : "You\u2019re not in a household now."}
    lead="Start one of your own to add your family and upload documents. To join someone else’s, open the invitation link they sent you."
    footnote="A new household starts empty." />;
}
