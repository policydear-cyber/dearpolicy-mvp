"use client";

import { useEffect, useState } from "react";
import { send } from "@/components/customer-fetch";
import { forHousehold } from "@/components/for-household";
import { customerMessage } from "@/components/customer-text";
import { KEEP_LAYOUTS_DAYS } from "@/lib/reading-quality/problems";

/** The owner's yes or no to keeping masked page layouts (lib/reading-quality/sharing.ts). Off unless they turn it on, on
 * its own and not part of any other agreement. Shown only when it is offered, or when it is on and can be turned off. */
export function ReadingChoice({ household }: { household: string | null }) {
  const [choice, setChoice] = useState<{ offered: boolean; share: boolean } | null>(null);
  const [saving, setSaving] = useState(false), [status, setStatus] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => {
    let on = true;
    void fetch("/api/household/reading-choice").then((r) => (r.ok ? r.json() : null)).then((d) => { if (on && d) setChoice(d); }).catch(() => undefined);
    return () => { on = false; };
  }, []);
  if (!choice?.offered) return null;

  async function choose(share: boolean) {
    if (saving) return;
    setSaving(true); setStatus(null);
    try {
      const response = await send(forHousehold("/api/household/reading-choice", household), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ share }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) return setStatus({ text: customerMessage(payload.error, "Could not save your choice. Please try again in a moment."), bad: true });
      setChoice({ offered: true, share });
      setStatus({ text: share ? "On. This applies to documents read from now on." : "Off. Every layout kept from your household is deleted.", bad: false });
    } catch {
      setStatus({ text: "Could not save your choice. Please try again in a moment.", bad: true });
    } finally { setSaving(false); }
  }

  return (
    <section className="section" data-testid="reading-choice">
      <div className="section-heading"><div><h2>Help improve reading</h2></div></div>
      <p className="lead">When DearPolicy misreads one of your documents, we can keep the layout of its pages to fix the problem for everyone. Names, amounts and other details are hidden first: words become xxx and digits become 9. Only common insurance words, such as “Sum assured”, and currency signs stay. Layouts are never used to train AI models.</p>
      <p className="lead">It&rsquo;s your choice, and DearPolicy works the same either way. Each layout is deleted after {KEEP_LAYOUTS_DAYS} days, or sooner if you delete the document or turn this off.</p>
      <p><strong>{choice.share ? "This is on." : "This is off."}</strong></p>
      <button type="button" className={`button ${choice.share ? "secondary" : "primary"}`} aria-busy={saving || undefined} disabled={saving} onClick={() => void choose(!choice.share)}>
        {saving ? "Saving…" : choice.share ? "Turn off and delete layouts" : "Turn on"}
      </button>
      {status && <div className={`upload-status${status.bad ? " error" : ""}`} role={status.bad ? "alert" : "status"}>{status.text}</div>}
    </section>
  );
}
