"use client";

import { send as sendWithin } from "@/components/customer-fetch";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { KEEP_REPORTS_DAYS, REPORT_KINDS, REPORT_KIND_CODES, type ReportKind } from "@/lib/reading-quality/problems";

/** The one way to say something was read wrongly, about one person's cover (Coverage) or one document (Documents). It
 * changes no amount: the note goes to DearPolicy (app/api/reading-reports). */
export function TellUs({ about, name, fixed = false }: { about: { personId: string } | { documentId: string }; name: string; /** A problem reported about this person was fixed (useFixedReports). */ fixed?: boolean }) {
  const [open, setOpen] = useState(false), [kind, setKind] = useState<ReportKind | "">(""), [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  // How long a note is kept is said only once notes are kept (recording has been started); before that it goes to a log.
  const [kept, setKept] = useState(false);
  useEffect(() => {
    if (!open) return;
    let on = true;
    void fetch("/api/reading-reports").then((r) => (r.ok ? r.json() : null)).then((d) => { if (on) setKept(d?.kept === true); }).catch(() => undefined);
    return () => { on = false; };
  }, [open]);
  // Opening moves the keyboard to the first question; Cancel puts it back on the link, and Send on the thank-you.
  const first = useRef<HTMLSelectElement>(null), link = useRef<HTMLButtonElement>(null), thanks = useRef<HTMLParagraphElement>(null), used = useRef(false);
  const sent = state === "sent";
  useEffect(() => {
    if (open) used.current = true;
    if (used.current) (sent ? thanks : open ? first : link).current?.focus();
  }, [open, sent]);
  const id = "report-" + ("personId" in about ? about.personId : about.documentId);
  const ready = !!kind && (kind !== "something_else" || !!text.trim());
  const send = async () => {
    setState("sending");
    const r = await sendWithin("/api/reading-reports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...about, kind, message: text }) });
    setState(r.ok ? "sent" : "error");
  };
  if (sent) return <p ref={thanks} tabIndex={-1} className="cov-wrong muted" role="status">Thanks. We&rsquo;ll look into it.</p>;
  if (!open) return <>{fixed ? <p className="cov-wrong muted" data-testid="report-fixed">A problem reported here is fixed. Choose Read again on <Link className="text-link" href="/policies">Documents</Link> to update it.</p> : null}<p className="cov-wrong"><button ref={link} type="button" className="link-button" onClick={() => setOpen(true)}>Something wrong<span className="sr-only"> {"documentId" in about ? "in" : "for"} {name}</span>? Tell us</button></p></>;
  return <form className="cov-report" data-testid="tell-us" onSubmit={(e) => { e.preventDefault(); if (ready && state !== "sending") void send(); }}>
    <label htmlFor={`${id}-kind`}>What looks wrong {"documentId" in about ? "in" : "for"} {name}?</label>
    <select ref={first} id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>
      <option value="" disabled>Choose one…</option>
      {REPORT_KIND_CODES.map((k) => <option key={k} value={k}>{REPORT_KINDS[k]}</option>)}
    </select>
    <label htmlFor={id}>What should it say?{kind === "something_else" ? "" : " (optional)"}</label>
    <textarea id={id} rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-kept`} placeholder="For example: the sum insured for the hospital plan should be S$1,000,000" />
    <p id={`${id}-kept`} className="muted">{kept ? <>We keep your note for {KEEP_REPORTS_DAYS} days to fix the problem, then delete it.</> : "Your note goes to the DearPolicy team."}</p>
    {/* Send is never disabled while sending: the browser would take the keyboard off it, and a failed send could not be sent again with Enter. */}
    <div className="schedule-controls">
      <button type="submit" className="button secondary compact" disabled={!ready} aria-busy={state === "sending" || undefined}>{state === "sending" ? "Sending…" : "Send"}</button>
      <button type="button" className="mini-button" disabled={state === "sending"} onClick={() => setOpen(false)}>Cancel</button>
    </div>
    {state === "error" ? <p className="alert error" role="alert">That didn&rsquo;t send. Please try again.</p> : null}
  </form>;
}

/** Ids of the documents and people whose reported problem was fixed lately. Nothing while it loads or when it can't. `changed`: asks again
 * when it changes. */
export function useFixedReports(changed = ""): { documents: string[]; people: string[] } {
  const [fixed, setFixed] = useState<{ documents: string[]; people: string[] }>({ documents: [], people: [] });
  useEffect(() => {
    let on = true;
    void fetch("/api/reading-reports").then((r) => (r.ok ? r.json() : null)).then((d) => { if (on && d?.fixed) setFixed(d.fixed); }).catch(() => undefined);
    return () => { on = false; };
  }, [changed]);
  return fixed;
}
