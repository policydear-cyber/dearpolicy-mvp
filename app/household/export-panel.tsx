"use client";

import { forHousehold } from "@/components/for-household";
import { NO_CONNECTION_MESSAGE, SEND_TIMEOUT_MS, send } from "@/components/customer-fetch";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type ExportState = { id: string; status: "pending" | "running" | "ready" | "failed" | "expired"; byteSize: number | null; requestedAt?: string | null; expiresAt: string | null };

const over = (row: ExportState) => row.status === "ready" || row.status === "failed" || row.status === "expired";
/** A copy asked for longer ago than this and still not ready isn't waited for on opening the page. */
const STILL_COMING_MS = 60 * 60_000;
const DOWNLOAD_LIMIT_MS = 120_000;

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
 * route. A copy asked for earlier is found again on coming back: the page said
 * "Check back in a few minutes" and "for 24 hours", then forgot it on leaving. Never shows file paths or storage details. */
export function HouseholdExportPanel({ household }: { household: string | null }) {
  const [state, setState] = useState<ExportState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [fetching, setFetching] = useState(false);
  const [signInAgain, setSignInAgain] = useState(false);
  // One wait at a time, none once the page has gone, and an earlier copy never replaces one asked for here.
  const waiting = useRef(false), gone = useRef(false), asked = useRef(false);

  /** Waits for a copy, unless one is being waited for already. */
  async function follow(row: ExportState) {
    if (waiting.current || gone.current) return;
    setState(row);
    if (over(row)) return;
    waiting.current = true;
    setBusy(true);
    setMessage("");
    try { await poll(row.id); } finally { waiting.current = false; setBusy(false); }
  }

  // The copy asked for before the page was left or refreshed.
  useEffect(() => {
    gone.current = false;
    void (async () => {
      const res = await send("/api/household/export", { cache: "no-store" });
      const found = ((await res.json().catch(() => ({}))) as { exports?: ExportState[] }).exports;
      // The newest one of use: a later one that failed doesn't hide a copy that can still be downloaded.
      const last = res.ok && Array.isArray(found) ? found.find((row) => row.status === "ready" ? Date.parse(row.expiresAt ?? "") > Date.now() : !over(row) && Date.now() - Date.parse(row.requestedAt ?? "") < STILL_COMING_MS) : undefined;
      if (last && !asked.current) await follow(last);
    })();
    return () => { gone.current = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The wait ended before the copy was ready, on a phone locked again and again for one: look when the page is back.
  const unfinished = !busy && state && !over(state) ? state : null;
  useEffect(() => {
    if (!unfinished) return;
    const look = () => { if (document.visibilityState === "visible") void follow(unfinished); };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [unfinished]); // eslint-disable-line react-hooks/exhaustive-deps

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
        if (over(row)) return;
      }
      if (gone.current) return;
      if (awake >= 5 * 60_000) break;
      await new Promise((resolve) => setTimeout(resolve, 2000));
      awake += Math.min(Date.now() - from, SEND_TIMEOUT_MS + 5_000);
    }
    setMessage("Still preparing. Check back in a few minutes.");
  }

  async function start() {
    if (waiting.current) return;
    waiting.current = asked.current = true;
    setBusy(true);
    setMessage("");
    setSignInAgain(false);
    try {
      const res = await send(forHousehold("/api/household/export", household), { method: "POST", headers: { "Idempotency-Key": crypto.randomUUID() } });
      const body = await res.json().catch(() => ({}));
      if (body.noConnection) { setMessage(NO_CONNECTION_MESSAGE); return; }
      if (res.status === 401) { setMessage("Please sign in again, then prepare the download."); setSignInAgain(true); return; }
      if (res.status === 403) { setMessage("Only an owner of this household can download its data."); return; }
      if (body.reasonCode === "ANOTHER_HOUSEHOLD_OPEN") { setMessage(body.error); return; }
      if (!res.ok) { setMessage("The download could not be started. Please try again."); return; }
      setState(body as ExportState);
      await poll((body as ExportState).id);
    } finally {
      waiting.current = false;
      setBusy(false);
    }
  }

  /** The server hands the copy over only to someone who signed in within the last few minutes. Followed as a plain link,
   * its refusal was saved or shown as a page of code; asked for here, it is said. */
  async function download(event: React.MouseEvent, copy: ExportState) {
    event.preventDefault();
    if (fetching) return;
    setFetching(true);
    setMessage("");
    setSignInAgain(false);
    try {
      const res = await send(`/api/household/export/${copy.id}/download`, { cache: "no-store", timeoutMs: DOWNLOAD_LIMIT_MS });
      if (res.status === 401) { setMessage("Please sign in again, then download it."); setSignInAgain(true); return; }
      if (res.status === 410) { setState({ ...copy, status: "expired" }); return; }
      // Not this household's: another one was opened since, in another tab.
      if (res.status === 404) { setMessage("This download isn\u2019t in the household that\u2019s open now. Refresh the page."); return; }
      if (!res.ok) { setMessage((await res.json().catch(() => ({}))).noConnection ? NO_CONNECTION_MESSAGE : "The download didn\u2019t work. Please try again in a moment."); return; }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `household-export-${copy.id}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } finally {
      setFetching(false);
    }
  }

  const size = state?.byteSize ? ` (${Math.max(1, Math.round(state.byteSize / 1024))} KB)` : "";
  return (
    <section className="section" data-testid="household-export">
      <div className="section-heading"><div><h2>Download your household&apos;s data</h2></div></div>
      <p className="lead">A copy of everything this household has stored in DearPolicy: family members, policy details and claims. Preparing it can take a few minutes. Once it is ready, you can download it for 24 hours.</p>
      <button className="button secondary" type="button" onClick={() => void start()} disabled={busy}>{busy ? "Preparing…" : "Prepare my download"}</button>
      {state && <p className="lead" data-testid="household-export-status">{statusCopy[state.status]}</p>}
      {state?.status === "ready" && <p><a className="button primary" data-testid="household-export-download" href={`/api/household/export/${state.id}/download`} download onClick={(event) => void download(event, state)} aria-disabled={fetching || undefined}>{fetching ? "Downloading…" : `Download${size}`}</a>{state.expiresAt ? <small> {state.requestedAt ? `Prepared ${new Date(state.requestedAt).toLocaleString()}. ` : ""}Available until {new Date(state.expiresAt).toLocaleString()}.</small> : null}</p>}
      {message && <p className="lead" role="status">{message}{signInAgain && <> <Link href={`/login?next=${encodeURIComponent("/household")}`}>Sign in again</Link></>}</p>}
    </section>
  );
}
