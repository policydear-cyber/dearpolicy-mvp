"use client";

import { send as sendWithin } from "@/components/customer-fetch";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { KEEP_REPORTS_DAYS, REPORT_KINDS, REPORT_KIND_CODES, REPORT_UNAVAILABLE_CODE, REPORT_UNAVAILABLE_MESSAGE, type ReportKind } from "@/lib/reading-quality/problems";

/** The one way to say something was read wrongly, about one person's cover (Coverage) or one document (Documents). It
 * changes no amount: the note goes to DearPolicy (app/api/reading-reports). */
export function TellUs({ about, name, fixed = false }: { about: { personId: string } | { documentId: string }; name: string; /** A problem reported about this person was fixed (useFixedReports). */ fixed?: boolean }) {
  const [open, setOpen] = useState(false), [kind, setKind] = useState<ReportKind | "">(""), [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [kept, setKept] = useState<boolean | null>(null), [check, setCheck] = useState(0);
  useEffect(() => {
    if (!open) return;
    let on = true;
    void sendWithin("/api/reading-reports", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (on) setKept(d?.kept === true); }).catch(() => { if (on) setKept(false); });
    return () => { on = false; };
  }, [open, check]);
  // Opening moves the keyboard to the first question; Cancel puts it back on the link, and Send on the thank-you.
  const first = useRef<HTMLSelectElement>(null), link = useRef<HTMLButtonElement>(null), thanks = useRef<HTMLParagraphElement>(null), availability = useRef<HTMLParagraphElement>(null), used = useRef(false);
  const sent = state === "sent";
  useEffect(() => {
    if (open) used.current = true;
    if (used.current) (sent ? thanks : open ? kept === true ? first : availability : link).current?.focus();
  }, [open, sent, kept]);
  const id = "report-" + ("personId" in about ? about.personId : about.documentId);
  const ready = kept === true && !!kind && (kind !== "something_else" || !!text.trim());
  const send = async () => {
    if (!ready || state === "sending") return;
    setState("sending");
    const r = await sendWithin("/api/reading-reports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...about, kind, message: text }) });
    const result = await r.json().catch(() => null);
    if (r.ok && result?.ok === true) setState("sent");
    else {
      setState("error");
      if (result?.code === REPORT_UNAVAILABLE_CODE) setKept(false);
    }
  };
  const retry = () => { setKept(null); setState("idle"); setCheck((n) => n + 1); };
  if (sent) return <p ref={thanks} tabIndex={-1} className="cov-wrong muted" role="status">Thanks. We&rsquo;ll look into it.</p>;
  if (!open) return <>{fixed ? <p className="cov-wrong muted" data-testid="report-fixed">A problem reported here is fixed. Choose Read again on <Link className="text-link" href="/policies">Documents</Link> to update it.</p> : null}<p className="cov-wrong"><button ref={link} type="button" className="link-button" onClick={() => { setKept(null); setState("idle"); setOpen(true); }}>Something wrong<span className="sr-only"> {"documentId" in about ? "in" : "for"} {name}</span>? Tell us</button></p></>;
  if (kept !== true) return <div className="cov-report" data-testid="tell-us-availability">
    <p ref={availability} tabIndex={-1} role={state === "error" ? "alert" : "status"}>{kept === null ? "Checking whether reports are available." : REPORT_UNAVAILABLE_MESSAGE}{state === "error" ? " Your note is still here; we couldn’t confirm it was saved." : ""}</p>
    <div className="schedule-controls">
      {kept === false ? <button type="button" className="button secondary compact" onClick={retry}>Try again</button> : null}
      <button type="button" className="mini-button" onClick={() => setOpen(false)}>Cancel</button>
    </div>
  </div>;
  return <form className="cov-report" data-testid="tell-us" onSubmit={(e) => { e.preventDefault(); if (ready && state !== "sending") void send(); }}>
    <label htmlFor={`${id}-kind`}>What looks wrong {"documentId" in about ? "in" : "for"} {name}?</label>
    <select ref={first} id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>
      <option value="" disabled>Choose one…</option>
      {REPORT_KIND_CODES.map((k) => <option key={k} value={k}>{REPORT_KINDS[k]}</option>)}
    </select>
    <label htmlFor={id}>What should it say?{kind === "something_else" ? "" : " (optional)"}</label>
    <textarea id={id} rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-kept`} placeholder="For example: a benefit appears under the wrong plan" />
    <p id={`${id}-kept`} className="muted">We keep your note for {KEEP_REPORTS_DAYS} days to fix the problem, then delete it. Please leave out names, policy numbers, amounts and health details.</p>
    {/* Send is never disabled while sending: the browser would take the keyboard off it, and a failed send could not be sent again with Enter. */}
    <div className="schedule-controls">
      <button type="submit" className="button secondary compact" disabled={!ready} aria-busy={state === "sending" || undefined}>{state === "sending" ? "Sending…" : "Send"}</button>
      <button type="button" className="mini-button" disabled={state === "sending"} onClick={() => setOpen(false)}>Cancel</button>
    </div>
    {state === "error" ? <p className="alert error" role="alert">We couldn&rsquo;t confirm your report was saved. Please try again.</p> : null}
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
