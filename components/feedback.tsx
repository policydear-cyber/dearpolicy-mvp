"use client";

import { useEffect, useRef, useState } from "react";
import { send } from "@/components/customer-fetch";
import { customerMessage } from "@/components/customer-text";
import { Icon } from "@/components/icons";
import { useSending } from "@/components/use-sending";
import { FEEDBACK_KINDS, FEEDBACK_KIND_CODES, FEEDBACK_MAX, KEEP_FEEDBACK_DAYS, type FeedbackKind } from "@/lib/feedback/kinds";

/** Whether this household's pages offer "Share feedback": asked once per visit, and no page waits for it. */
export function useFeedbackOffered(enabled: boolean): boolean {
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    if (!enabled || offered) return;
    let on = true;
    void fetch("/api/feedback").then((r) => (r.ok ? r.json() : null)).then((d) => { if (on && d?.open === true) setOffered(true); }).catch(() => undefined);
    return () => { on = false; };
  }, [enabled, offered]);
  return enabled && offered;
}

/** "Share feedback", over the page the person is on. It only ever opens when they press its button, and what they typed
 * stays if they close it before sending. */
export function FeedbackDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<FeedbackKind>("idea"), [text, setText] = useState("");
  const [sent, setSent] = useState(false), [problem, setProblem] = useState("");
  const [sending, run] = useSending();
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) { setSent(false); setProblem(""); d.showModal(); d.querySelector("textarea")?.focus(); }
    if (!open && d.open) d.close();
  }, [open]);
  const submit = () => run("feedback", async () => {
    setProblem("");
    const response = await send("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, message: text }) });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      return setProblem(customerMessage(payload.error, "Your feedback didn’t send. It’s still here, so you can try again."));
    }
    setText(""); setSent(true);
  });
  return (
    <dialog ref={dialog} className="feedback-dialog" aria-labelledby="feedback-h" data-testid="feedback-dialog" onClose={onClose}
      onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
      <div className="feedback-body">
        <div className="feedback-head"><h2 id="feedback-h">Share feedback</h2>
          <button type="button" className="theme-toggle icon-only" aria-label="Close" onClick={() => dialog.current?.close()}><Icon name="close" /></button></div>
        {sent ? <>
          <p role="status">Thank you. The DearPolicy team will read it.</p>
          <div className="schedule-controls"><button type="button" className="button secondary" autoFocus onClick={() => dialog.current?.close()}>Close</button></div>
        </> : <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) void submit(); }}>
          <fieldset className="feedback-kinds"><legend className="sr-only">What is it about?</legend>
            {FEEDBACK_KIND_CODES.map((k) => <label key={k}><input type="radio" name="feedback-kind" value={k} checked={kind === k} onChange={() => setKind(k)} /><span>{FEEDBACK_KINDS[k]}</span></label>)}
          </fieldset>
          <label htmlFor="feedback-text">What would make DearPolicy better for you?</label>
          <textarea id="feedback-text" rows={5} maxLength={FEEDBACK_MAX} value={text} onChange={(e) => setText(e.target.value)} aria-describedby="feedback-kept" />
          <p id="feedback-kept" className="muted">Please leave out policy numbers and health details. The DearPolicy team reads every note and deletes it after {KEEP_FEEDBACK_DAYS} days.</p>
          {problem ? <p className="alert error" role="alert">{problem}</p> : null}
          <button type="submit" className="button primary" disabled={!text.trim()} aria-busy={sending.has("feedback") || undefined}>{sending.has("feedback") ? "Sending…" : "Send feedback"}</button>
        </form>}
      </div>
    </dialog>
  );
}
