"use client";

import { useActionState } from "react";
import { markFeedbackAction, openFeedbackAction, type FeedbackState } from "./actions";

export function OpenFeedback() {
  const [state, action, pending] = useActionState<FeedbackState>(openFeedbackAction, { result: null });
  return (
    <form action={action} className="admin-inline-confirm">
      <button type="submit" className="button primary" disabled={pending}>{pending ? "Opening…" : "Open feedback"}</button>
      {state.result && !state.result.ok && <p className="alert error" role="alert">{state.result.reason}</p>}
    </form>
  );
}

export function MarkFeedback({ id, status }: { id: string; status: "open" | "done" }) {
  const [state, action, pending] = useActionState<FeedbackState, FormData>(markFeedbackAction, { result: null });
  return (
    <form action={action} className="admin-inline-confirm">
      <input type="hidden" name="id" value={id} />
      <button type="submit" name="status" value={status === "open" ? "done" : "open"} className="mini-button" disabled={pending}>{status === "open" ? "Mark as done" : "Reopen"}</button>
      {state.result && !state.result.ok && <p className="alert error" role="alert">{state.result.reason}</p>}
    </form>
  );
}
