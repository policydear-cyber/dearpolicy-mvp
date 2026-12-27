"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { send } from "@/components/customer-fetch";
import { shownChatTitle } from "@/lib/chat/title";
import { sgDate } from "@/components/format-date";

const ROUTE = "/api/chat/guided";
const TOPICS = ["life_limit", "critical_illness_limit", "accident_limit", "cancellation_terms"] as const;
type TopicId = typeof TOPICS[number];
type Person = { id: string; name: string };
type Topic = { id: TopicId; label: string };
type GuidedMode = { enabled: true; householdId: string; owner: boolean; people: Person[]; topics: Topic[] };
type Mode = { enabled: false } | GuidedMode;
type Fact = { kind: "printed_limit" | "printed_clause"; document: string; page: number; excerpt: string; amountText?: string; policyId: string };
type GuidedResult = { status: "answer" | "uncertain" | "unavailable"; message: string; facts: Fact[] };
type LookupFailure = { kind: "retry" | "refresh" | "signin"; message: string };

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const nonempty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const topicId = (v: unknown): v is TopicId => typeof v === "string" && TOPICS.some(id => id === v);
const person = (v: unknown): v is Person => object(v) && nonempty(v.id) && nonempty(v.name);
const topic = (v: unknown): v is Topic => object(v) && topicId(v.id) && nonempty(v.label);
const uniqueIds = (rows: { id: string }[]) => new Set(rows.map(r => r.id)).size === rows.length;

function readMode(v: unknown): Mode | null {
  if (!object(v)) return null;
  if (v.enabled === false) return Object.keys(v).length === 1 ? { enabled: false } : null;
  if (v.enabled !== true || !nonempty(v.householdId) || typeof v.owner !== "boolean" ||
      !Array.isArray(v.people) || !v.people.every(person) || !uniqueIds(v.people) ||
      !Array.isArray(v.topics) || !v.topics.every(topic) || !uniqueIds(v.topics)) return null;
  // Pick the contract fields, not arbitrary JSON supplied alongside them.
  return { enabled: true, householdId: v.householdId, owner: v.owner, people: v.people, topics: v.topics };
}

function fact(v: unknown): v is Fact {
  return object(v) && (v.kind === "printed_limit" || v.kind === "printed_clause") &&
    nonempty(v.document) && nonempty(v.policyId) && nonempty(v.excerpt) &&
    typeof v.page === "number" && Number.isInteger(v.page) && v.page > 0 &&
    (v.kind === "printed_limit" ? nonempty(v.amountText) : v.amountText === undefined);
}
function readResult(v: unknown): GuidedResult | null {
  if (!object(v) || (v.status !== "answer" && v.status !== "uncertain" && v.status !== "unavailable") ||
      !nonempty(v.message) || !Array.isArray(v.facts) || !v.facts.every(fact) ||
      (v.status === "answer" ? v.facts.length !== 1 : v.facts.length !== 0)) return null;
  return { status: v.status, message: v.message, facts: v.facts };
}

/** Only the server's explicit off mode mounts the unchanged legacy chat.
 * A failed, unfinished, or malformed mode read never shows its composer. */
export function GuidedAskGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ kind: "loading" | "error" } | { kind: "ready"; mode: Mode }>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const reload = () => { setState({ kind: "loading" }); setAttempt(n => n + 1); };
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await send(ROUTE, { cache: "no-store", signal: controller.signal });
        const data: unknown = await response.json();
        if (controller.signal.aborted) return;
        const mode = response.ok ? readMode(data) : null;
        setState(mode ? { kind: "ready", mode } : { kind: "error" });
      } catch {
        if (!controller.signal.aborted) setState({ kind: "error" });
      }
    })();
    return () => controller.abort();
  }, [attempt]);

  if (state.kind === "ready" && !state.mode.enabled) return <>{children}</>;
  if (state.kind === "ready" && state.mode.enabled) {
    return <GuidedAsk key={state.mode.householdId} mode={state.mode} reload={reload}/>;
  }
  return <div className="page chat-page">
    <header className="chat-header"><h1><span className="title-icon"><Icon name="ask"/></span>Ask DearPolicy</h1></header>
    {state.kind === "loading" ? <p role="status">Checking what’s available…</p> : <>
      <p role="alert">Ask couldn’t be opened. Check your connection and try again.</p>
      <button className="button secondary" type="button" onClick={reload}>Try again</button>
    </>}
    <p><Link href="/policies" className="text-link">Open Documents</Link> · <Link href="/household" className="text-link">Household settings</Link></p>
  </div>;
}

/** A read can be retried explicitly; a stale person/household/permission must
 * be re-read before another submission. Do not show server exception text. */
function lookupFailure(status: number, data?: unknown): LookupFailure {
  if (status === 401) return { kind: "signin", message: "Your sign-in couldn’t be confirmed. Sign in again before checking a policy." };
  if (status === 409) return { kind: "refresh", message: "This page shows a different household. Refresh choices before checking a policy." };
  if (status === 404) return { kind: "refresh", message: "The selected person or household couldn’t be found. Refresh choices before trying again." };
  if (status === 400 || status === 403) return { kind: "refresh", message: "These choices can’t be checked now. Refresh choices before trying again." };
  if (status === 429) return { kind: "retry", message: "Too many checks just now. Your choices are kept. Try again later." };
  if (object(data) && data.noConnection === true) return { kind: "retry", message: "DearPolicy couldn’t be reached. Your choices are kept. Try again when connected." };
  if (status >= 500) return { kind: "retry", message: "This fact couldn’t be checked just now. Your choices are kept. Try again." };
  return { kind: "retry", message: "We couldn’t confirm an answer. Your choices are kept. Try again." };
}

function GuidedAsk({ mode, reload }: { mode: GuidedMode; reload: () => void }) {
  const params = useSearchParams();
  // A preselected person from a member-scoped link must actually exist in this household.
  // Old arbitrary ask/conversation query strings are never used by this screen.
  const [memberId, setMemberId] = useState(() => {
    const id = params.get("member");
    return id && mode.people.some(p => p.id === id) ? id : "";
  });
  const [selectedTopic, setSelectedTopic] = useState<TopicId | "">("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<GuidedResult | null>(null);
  const [error, setError] = useState<LookupFailure | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const checkButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const signInLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => () => inFlight.current?.abort(), []);

  const chosenPerson = mode.people.find(p => p.id === memberId);
  const chosenTopic = mode.topics.find(t => t.id === selectedTopic);
  const contextNeedsRefresh = error?.kind === "refresh" || error?.kind === "signin";
  const retry = error?.kind === "retry" || result?.status === "unavailable";
  // Restore the action when a disabled/removed control lost focus. Never take
  // focus away from someone who chose another link while a check was waiting.
  useEffect(() => {
    if (busy || (!error && result?.status !== "unavailable")) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body && active !== document.documentElement && active !== checkButton.current && active !== refreshButton.current && active !== signInLink.current) return;
    if (error?.kind === "refresh") refreshButton.current?.focus();
    else if (error?.kind === "signin") signInLink.current?.focus();
    else checkButton.current?.focus();
  }, [busy, error, result]);
  function clearResult() { setResult(null); setError(null); }
  async function check(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (contextNeedsRefresh || !chosenPerson || !chosenTopic || inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    clearResult(); setBusy(true);
    try {
      const response = await send(ROUTE, {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ household: mode.householdId, memberId: chosenPerson.id, topic: chosenTopic.id }),
        signal: controller.signal,
      });
      const data: unknown = await response.json();
      if (controller.signal.aborted) return;
      const answer = response.ok ? readResult(data) : null;
      if (answer) setResult(answer);
      else {
        const failure = lookupFailure(response.status, data);
        if (failure.kind !== "retry") { setMemberId(""); setSelectedTopic(""); }
        setError(failure);
      }
    } catch {
      if (!controller.signal.aborted) setError(lookupFailure(0));
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }

  return <div className="page chat-page" data-testid="guided-ask" style={{ maxWidth: "52rem", marginInline: "auto" }}>
    <header className="chat-header">
      <h1><span className="title-icon"><Icon name="ask"/></span>Ask DearPolicy</h1>
    </header>
    <p className="lead">{contextNeedsRefresh ? "We need to check your current access before looking up another policy fact." : "Choose a person and a policy topic. We’ll look for the words and page in their documents."}</p>
    <p className="chat-disclaimer" data-testid="guided-scope">Open-ended chat and claim estimates aren’t available in this guided beta. A printed benefit is not a promise of payment. Your insurer decides any claim.</p>

    {contextNeedsRefresh ? null : !mode.people.length ? <div className="empty-card">
      <h2>{mode.owner ? "Add a person first" : "No people yet"}</h2>
      <p>{mode.owner ? "Add yourself or a person covered by your policy before checking what it says." : "The household owner can add the people covered by its policies."}</p>
      <Link className="button secondary" href="/family">Open People</Link>
    </div> : !mode.topics.length ? <div className="empty-card">
      <p>No guided topics are available right now.</p><button className="button secondary" type="button" onClick={reload}>Refresh choices</button>
    </div> : <section className="section" aria-label="Choose a guided policy question">
      <form className="field" onSubmit={check} style={{ maxWidth: "36rem" }}>
        <label htmlFor="guided-person">Whose policy?</label>
        <select id="guided-person" value={memberId} disabled={busy} required
          style={{ width: "100%", minWidth: 0 }}
          onChange={e => { setMemberId(e.target.value); clearResult(); }}>
          <option value="" disabled>Choose a person…</option>
          {mode.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <label htmlFor="guided-topic">What would you like to check?</label>
        <select id="guided-topic" value={selectedTopic} disabled={busy} required
          style={{ width: "100%", minWidth: 0 }}
          onChange={e => { setSelectedTopic(topicId(e.target.value) ? e.target.value : ""); clearResult(); }}>
          <option value="" disabled>Choose a topic…</option>
          {mode.topics.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
        <button ref={checkButton} type="submit" className="button primary" disabled={!chosenPerson || !chosenTopic || busy} aria-busy={busy}>
          {busy ? "Checking documents…" : retry ? "Try again" : "Check policy"}
        </button>
      </form>
    </section>}

    {busy && <p role="status">Checking the selected person’s documents…</p>}
    {error && <div className="alert error" role="alert">
      <p>{error.message}</p>
      {error.kind === "refresh" && <button ref={refreshButton} className="button secondary" type="button" onClick={reload}>Refresh choices</button>}
      {error.kind === "signin" && <Link ref={signInLink} className="button secondary" href="/login">Sign in</Link>}
    </div>}
    {result && <section className="section" aria-labelledby="guided-result-heading" data-testid="guided-result">
      <div aria-live="polite">
        <h2 id="guided-result-heading">{result.status === "answer" ? "What the policy says" : result.status === "uncertain" ? "Couldn’t confirm from the documents" : "Not available right now"}</h2>
        <p style={{ overflowWrap: "anywhere" }}><strong>{chosenPerson?.name}</strong> · {chosenTopic?.label}</p>
        <p style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{result.message}</p>
      </div>
      {result.status === "answer" && <div className="source-list">
        {result.facts.map((f, i) => <article className="answer-card" key={f.policyId + ":" + f.page + ":" + i} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
          <p><strong>{f.kind === "printed_limit" ? "Policy-stated amount" : "Printed policy wording"}</strong></p>
          {f.kind === "printed_limit" && f.amountText && <p><strong>{f.amountText}</strong></p>}
          <p><strong>{f.document}</strong> · page {f.page}</p>
          <blockquote style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", marginInline: 0 }}>“{f.excerpt}”</blockquote>
          <Link className="text-link" href={"/policies#doc-" + encodeURIComponent(f.policyId)} aria-label={"Open " + f.document + " in Documents, cited page " + f.page}>Open in Documents</Link>
        </article>)}
      </div>}
      {result.status === "answer" && result.facts.some(f => f.kind === "printed_limit") && <p className="chat-disclaimer">This is the figure printed in the policy, not an estimate of what an insurer will pay.</p>}
      {result.status === "uncertain" && <>
        <p>That doesn’t mean there’s no cover. Check the original papers and any later changes. {mode.owner ? "You can add missing papers or follow the reading guidance in Documents." : "The household owner can add missing papers or follow the reading guidance in Documents."}</p>
        {result.facts.length > 0 && <ul>{result.facts.map((f, i) => <li key={f.policyId + ":" + f.page + ":" + i} style={{ overflowWrap: "anywhere" }}><Link className="text-link" href={"/policies#doc-" + encodeURIComponent(f.policyId)}>{f.document} · page {f.page}</Link></li>)}</ul>}
      </>}
      {result.status === "unavailable" && <p>Your choices are kept. Try again later or check the original papers in Documents.</p>}
    </section>}

    <p><Link className="text-link" href="/policies">Open Documents</Link> · <Link className="text-link" href="/household">{!contextNeedsRefresh && mode.owner ? "Household settings and export" : "Household settings"}</Link></p>
    {!contextNeedsRefresh && (mode.owner ? <PreviousChats household={mode.householdId}/> : <p className="muted owner-only-note">Only the household owner can export or delete previous chats.</p>)}
  </div>;
}

type SavedChat = { id: string; title: string; updated_at: string };
type HistoryPage = { conversations: SavedChat[]; nextCursor: string | null };
function readHistory(v: unknown, household: string): HistoryPage | null {
  if (!object(v) || v.householdId !== household || !Array.isArray(v.conversations) ||
      !(v.nextCursor === null || nonempty(v.nextCursor))) return null;
  const entries: SavedChat[] = [];
  for (const item of v.conversations) {
    if (!object(item) || !nonempty(item.id) || typeof item.title !== "string" || !nonempty(item.updated_at)) return null;
    entries.push({ id: item.id, title: "Previous chat", updated_at: item.updated_at });
  }
  return uniqueIds(entries) ? { conversations: entries, nextCursor: v.nextCursor } : null;
}

/** Owner-only metadata and existing delete control, no opening old answers or requesting details/jobs. */
function PreviousChats({ household }: { household: string }) {
  const [history, setHistory] = useState<HistoryPage | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  async function fetchHistory(cursor?: string | null) {
    const response = await send("/api/chat/history?scope=all" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), { cache: "no-store" });
    const data: unknown = await response.json();
    const found = response.ok ? readHistory(data, household) : null;
    if (!found) throw new Error("history");
    return found;
  }
  async function load(cursor?: string | null) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); setConfirm(null);
    try {
      const found = await fetchHistory(cursor);
      if (!alive.current) return;
      setHistory(prev => cursor && prev ? {
        conversations: [...prev.conversations, ...found.conversations.filter(c => !prev.conversations.some(p => p.id === c.id))],
        nextCursor: found.nextCursor,
      } : found);
    } catch {
      if (alive.current) { setHistory(null); setError("Previous chats couldn’t be loaded. Try again."); }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function remove(id: string) {
    if (confirm !== id || inFlight.current || !history) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice(""); setConfirm(null);
    try {
      const body = id === "all" ? { scope: "all", household } : { conversationId: id, household };
      const response = await send("/api/chat/history", {
        method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const data: unknown = await response.json();
      if (!response.ok || !object(data) || data.deleted !== true) throw new Error("deletion");
      if (!alive.current) return;
      setNotice(id === "all" ? "Previous chats deleted." : "Chat deleted.");
      setHistory(null);
      try {
        const found = await fetchHistory();
        if (alive.current) setHistory(found);
      } catch {
        if (alive.current) setError("Deletion was confirmed, but we couldn’t refresh the list. Load it again.");
      }
    } catch {
      if (alive.current) {
        setHistory(null);
        setError("We couldn’t confirm deletion. Load the list to check before trying again.");
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return <section className="section" aria-labelledby="guided-history-heading">
    <h2 id="guided-history-heading">Previous chats</h2>
    <p>Open-ended chats are not available in this beta. You can delete earlier chats or use the household export in settings.</p>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {!history && <button className="button secondary" type="button" disabled={busy} onClick={() => void load()}>{busy ? "Checking…" : "Manage previous chats"}</button>}
    {history && <>
      {!history.conversations.length ? <p>No previous chats.</p> : <>
        <ul className="field">
          {history.conversations.map(c => <li key={c.id} style={{ listStyle: "none", overflowWrap: "anywhere" }}>
            <p><strong>{shownChatTitle(c.title)}</strong> · {sgDate(c.updated_at)}</p>
            <button className={"mini-button" + (confirm === c.id ? " danger armed" : "")} disabled={busy} type="button"
              aria-label={(confirm === c.id ? "Confirm delete chat: " : "Delete chat: ") + shownChatTitle(c.title) + ", " + sgDate(c.updated_at)}
              onClick={() => confirm === c.id ? void remove(c.id) : setConfirm(c.id)}>{confirm === c.id ? "Confirm delete" : "Delete"}</button>
            {confirm === c.id && <button className="mini-button" type="button" onClick={() => setConfirm(null)}>Cancel</button>}
          </li>)}
        </ul>
        {history.nextCursor && <button type="button" disabled={busy} className="mini-button" onClick={() => void load(history.nextCursor)}>Load more chats</button>}
        <button className={"mini-button" + (confirm === "all" ? " danger armed" : "")} disabled={busy} type="button"
          onClick={() => confirm === "all" ? void remove("all") : setConfirm("all")}>{confirm === "all" ? "Confirm delete all" : "Delete all previous chats"}</button>
        {confirm === "all" && <button className="mini-button" type="button" onClick={() => setConfirm(null)}>Cancel</button>}
        {confirm && <p role="status">Deleting saved chats can’t be undone. Separate claim records may remain. The household export does not include chat transcripts.</p>}
      </>}
      <p><Link className="text-link" href="/household">Household export and deletion settings</Link></p>
    </>}
  </section>;
}
