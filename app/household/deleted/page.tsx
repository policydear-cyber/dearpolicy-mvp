"use client";
import { useEffect, useState } from "react";
import { send } from "@/components/customer-fetch";
import { forgetJustDeleted, wasJustDeleted } from "@/components/device-memory";
import { StartHousehold } from "@/components/start-household";

/** Round 5 (item 2): where "Permanently delete household" lands: says what happened and offers what can be done next. */
export default function HouseholdDeletedPage() {
  // Someone who belongs to another household too goes on to that one: there is none to start.
  const [other, setOther] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      const response = await send("/api/household", { cache: "no-store" });
      const data = response.ok ? await response.json().catch(() => null) : null;
      if (!data?.activeHouseholdId) return;
      if (wasJustDeleted()) setOther(data.activeHouseholdName ?? ""); else window.location.replace("/");
    })();
  }, []);
  return <StartHousehold testid="household-deleted" eyebrow="Household deleted" title="Your household has been deleted." other={other} onLeave={forgetJustDeleted}
    lead="Its family members, documents, claims and chats have been removed, and DearPolicy no longer uses any of them. You can still sign in with the same email."
    footnote={other === null ? "A new household starts empty. You add your family and upload your documents again." : ""} />;
}
