"use client";
import { useEffect, useState } from "react";
import { send } from "@/components/customer-fetch";
import { forgetJustDeleted, wasJustDeleted } from "@/components/device-memory";
import { HouseholdNotLoaded, StartHousehold } from "@/components/start-household";

/** Round 5 (item 2): where "Permanently delete household" lands: says what happened and offers what can be done next. */
export default function HouseholdDeletedPage() {
  // Someone who belongs to another household too goes on to that one: there is none to start.
  const [other, setOther] = useState<string | null>(null);
  // Straight after deleting, the page says so at once. Opened later, it first asks: it showed the line for a moment to
  // someone who still has a household, and kept it when the answer never came.
  const [known, setKnown] = useState<boolean | "failed">(false);
  useEffect(() => {
    if (wasJustDeleted()) setKnown(true);
    void (async () => {
      const response = await send("/api/household", { cache: "no-store" });
      const data = response.ok ? await response.json().catch(() => null) : null;
      if (!data && !wasJustDeleted()) { setKnown("failed"); return; }
      if (!data?.activeHouseholdId) { setKnown(true); return; }
      if (wasJustDeleted()) setOther(data.activeHouseholdName ?? ""); else window.location.replace("/");
    })();
  }, []);
  if (known === "failed") return <HouseholdNotLoaded />;
  if (!known) return <div className="page" style={{ maxWidth: 560, paddingTop: 72 }}><p className="muted" role="status">Loading…</p></div>;
  return <StartHousehold testid="household-deleted" eyebrow="Household deleted" title="Your household has been deleted." other={other} onLeave={forgetJustDeleted}
    lead="Its family members, documents, claims and chats have been removed, and DearPolicy no longer uses any of them. You can still sign in with the same email."
    footnote={other === null ? "A new household starts empty. You add your family and upload your documents again." : ""} />;
}
