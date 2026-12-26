"use client";

import { useActionState } from "react";
import { settleReportAction, startRecordingAction, type ReadingState } from "./actions";

export function StartRecording() {
  const [state, action, pending] = useActionState<ReadingState>(startRecordingAction, { result: null });
  return (
    <form action={action} className="admin-inline-confirm">
      <button type="submit" className="button primary" disabled={pending}>{pending ? "Starting…" : "Start recording"}</button>
      {state.result && !state.result.ok && <p className="alert error" role="alert">{state.result.reason}</p>}
    </form>
  );
}

/** Fixed tells the household so; Nothing to fix says nothing. */
export function SettleReport({ id, status }: { id: string; status: "open" | "fixed" | "closed" }) {
  const [state, action, pending] = useActionState<ReadingState, FormData>(settleReportAction, { result: null });
  return (
    <form action={action} className="admin-inline-confirm">
      <input type="hidden" name="id" value={id} />
      {status === "open" ? <>
        <button type="submit" name="status" value="fixed" className="mini-button" disabled={pending}>Fixed</button>
        <button type="submit" name="status" value="closed" className="mini-button" disabled={pending}>Nothing to fix</button>
      </> : <button type="submit" name="status" value="open" className="mini-button" disabled={pending}>Reopen</button>}
      {state.result && !state.result.ok && <p className="alert error" role="alert">{state.result.reason}</p>}
    </form>
  );
}
