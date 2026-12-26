"use client";

import { forHousehold } from "@/components/for-household";
import { NO_CONNECTION_MESSAGE, SEND_TIMEOUT_MS, send } from "@/components/customer-fetch";
import { useRef, useState } from "react";

type ExportState = { id: string; status: "pending" | "running" | "ready" | "failed" | "expired"; byteSize: number | null; expiresAt: string | null };

const statusCopy: Record<ExportState["status"], string> = {
  pending: "Preparing your download…",
  running: "Preparing your download…",
  ready: "Your download is ready.",
  failed: "The download could not be prepared. Nothing was changed. Press Prepare my download to try again.",
  expired: "This download has expired. Prepare a new one.",
};

/** Owner-only household data export, using the existing authorised export
 * routes (app/api/household/export/*): one idempotent request per click, the
 * status polled, then a download link served by the owner-only download
 * route. Never shows file paths or storage details. */
export function HouseholdExportPanel({ household }: { household: string | null }) {
  const [state, setState] = useState<ExportState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  /** Kept while a start has not been answered, so pressing again asks for the same copy, not a second one. */
  const startKey = useRef<string | null>(null);

  async function poll(id: string) {
    // By the clock, not by counting: on a silent connection each check can take half a minute. Time the phone was asleep
    // isn't counted, and a check always comes last, so a copy that got ready meanwhile is shown (Test engineer 1, PR 1619).
    let awake = 0;
    for (;;) {
      const from = Date.now();
      const res = await send(`/api/household/export/${id}`, { cache: "no-store" });
      if (res.ok) {
        const row = (await res.json()) as ExportState;
        setState(row);
        if (row.status === "ready" || row.status === "failed" || row.status === "expired") return;
      }
      if (awake >= 5 * 60_000) break;
      await new Promise((resolve) => setTimeout(resolve, 2000));
      awake += Math.min(Date.now() - from, SEND_TIMEOUT_MS + 5_000);
    }
    setMessage("Still preparing. Check back in a few minutes.");
  }

  async function start() {
    setBusy(true);
    setMessage("");
    startKey.current ??= crypto.randomUUID();
    try {
      const res = await send(forHousehold("/api/household/export", household), { method: "POST", headers: { "Idempotency-Key": startKey.current } });
      const body = await res.json().catch(() => ({}));
      if (body.noConnection) { setMessage(NO_CONNECTION_MESSAGE); return; }
      // A gateway that gave up says nothing about whether the copy was started.
      if (res.status < 500) startKey.current = null;
      if (res.status === 401) { setMessage("Please sign in again, then prepare the download."); return; }
      if (res.status === 403) { setMessage("Only an owner of this household can download its data."); return; }
      if (body.reasonCode === "ANOTHER_HOUSEHOLD_OPEN") { setMessage(body.error); return; }
      if (!res.ok) { setMessage("The download could not be started. Please try again."); return; }
      setState(body as ExportState);
      await poll((body as ExportState).id);
    } finally {
      setBusy(false);
    }
  }

  const size = state?.byteSize ? ` (${Math.max(1, Math.round(state.byteSize / 1024))} KB)` : "";
  return (
    <section className="section" data-testid="household-export">
      <div className="section-heading"><div><h2>Download your household&apos;s data</h2></div></div>
      <p className="lead">A copy of everything this household has stored in DearPolicy: family members, policy details and claims. Preparing it can take a few minutes. Once it is ready, you can download it for 24 hours.</p>
      <button className="button secondary" type="button" onClick={() => void start()} disabled={busy}>{busy ? "Preparing…" : "Prepare my download"}</button>
      {state && <p className="lead" data-testid="household-export-status">{statusCopy[state.status]}</p>}
      {state?.status === "ready" && <p><a className="button primary" data-testid="household-export-download" href={`/api/household/export/${state.id}/download`} download>Download{size}</a>{state.expiresAt ? <small> Available until {new Date(state.expiresAt).toLocaleString()}.</small> : null}</p>}
      {message && <p className="lead">{message}</p>}
    </section>
  );
}
