"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { HouseholdExportPanel } from "./export-panel";
import { AccountTabs } from "@/components/account-tabs";
import { Icon } from "@/components/icons";
import { customerMessage } from "@/components/customer-text";
import { clearHouseholdDeviceMemory, rememberHouseholdOpened, rememberJustDeleted } from "@/components/device-memory";
import { ReadingChoice } from "./reading-choice";
import { HOUSEHOLD_CURRENCIES, HOUSEHOLD_CURRENCY_LABELS, NO_HOUSEHOLD_CURRENCY } from "@/lib/documents/household-currency-options";
import { hasNoHousehold, openNoHousehold } from "@/components/no-household";
import { forHousehold } from "@/components/for-household";
import { send } from "@/components/customer-fetch";
import { useSending } from "@/components/use-sending";

type Household = { householdId: string; name: string; role: "owner" | "member"; empty?: boolean };
type Member = { householdId: string; userId: string; role: "owner" | "member"; createdAt: string; email?: string | null; isSelf?: boolean };

export default function HouseholdPage() {
  const [householdName, setHouseholdName] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [callerUserId, setCallerUserId] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Every household this account is in (its own, and any it was invited to), shown only when there is more than one.
  const [households, setHouseholds] = useState<Household[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [opening, setOpening] = useState("");
  const [openError, setOpenError] = useState("");
  const [status, setStatus] = useState("");
  // Whether the line under each Save button is a problem (drawn as one, and announced) or the saved confirmation.
  const [statusBad, setStatusBad] = useState(false);
  const [currencyBad, setCurrencyBad] = useState(false);
  // The household's own currency: what is stored ("" = not chosen, shown as the default) and what is picked.
  const [currencySaved, setCurrencySaved] = useState("");
  const [currencyInput, setCurrencyInput] = useState("");
  const [currencyStatus, setCurrencyStatus] = useState("");
  // Set when the person has just come back from changing their password (app/update-password/page.tsx).
  const [passwordChanged, setPasswordChanged] = useState(false);
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem("dearpolicy.passwordChanged") !== "1") return;
      window.sessionStorage.removeItem("dearpolicy.passwordChanged");
      setPasswordChanged(true);
    } catch { /* no banner */ }
  }, []);



  const [confirmName, setConfirmName] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [needsReauth, setNeedsReauth] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [sending, once] = useSending();

  /** The household could not be read: said as that. It used to read "You're not part of a household yet" to someone
   * whose household was fine, and a dropped connection left "Loading" up for good (failed-answers walk, 25 Dec). */
  const [loadFailed, setLoadFailed] = useState(false);

  async function refresh() {
    const response = await send("/api/household");
    const householdRes = await response.json().catch(() => ({}));
    if (response.ok && hasNoHousehold(householdRes)) return openNoHousehold();
    // The server lists the caller's memberships apart from the open household, so one without the other is a failed read.
    if (!response.ok || !Array.isArray(householdRes.memberships) || (householdRes.memberships.length > 0 && !householdRes.activeHouseholdName)) return setLoadFailed(true);
    setLoadFailed(false);
    const activeId: string | null = householdRes.activeHouseholdId ?? null;
    setActiveId(activeId);
    setHouseholds(Array.isArray(householdRes.households) ? householdRes.households : []);
    setHouseholdName(householdRes.activeHouseholdName ?? null);
    setNameInput(householdRes.activeHouseholdName ?? "");
    setCurrencySaved(householdRes.activeHouseholdCurrency ?? "");
    setCurrencyInput(householdRes.activeHouseholdCurrency ?? "");
    // Every entry in `memberships` belongs to the caller (listMemberships()
    // is scoped by the caller's own user id), so the entry for the active
    // household names the caller's own user id too -- no separate
    // "who am I" endpoint needed just to know which member row is "you".
    const mine = (householdRes.memberships ?? []).find((m: Member) => m.householdId === activeId);
    setCallerUserId(mine?.userId ?? null);

    if (activeId) {
      // Only to know whether the caller owns it (who may rename, export or delete); the list itself is on People.
      // If it can't be read, the caller's own role still comes from their membership: an owner was told "Only the household owner can…".
      const membersRes = await send("/api/household/members").then(async (r) => r.ok ? r.json() : null).catch(() => null);
      setMembers(Array.isArray(membersRes?.members) ? membersRes.members : mine ? [mine] : []);
    } else {
      setMembers([]);
    }
    setLoaded(true);
  }
  useEffect(() => { void refresh(); }, []);

  const isOwner = members.find((m) => m.userId === callerUserId)?.role === "owner";
  const selfEmail = members.find((m) => m.isSelf || m.userId === callerUserId)?.email ?? null;

  // The server checks the account really is in that household before it opens (app/api/household/switch).
  async function openHousehold(householdId: string) {
    setOpening(householdId);
    setOpenError("");
    try {
      const response = await send("/api/household/switch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ householdId }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload.activeHouseholdId !== householdId) throw new Error("not opened");
      // What this browser remembered belongs to the household just left.
      clearHouseholdDeviceMemory();
      rememberHouseholdOpened(householdId);
      // One full page load, so every page starts from the household just opened.
      window.location.assign("/");
    } catch {
      setOpenError("We couldn\u2019t open that household. Nothing has changed. Please try again in a moment.");
      setOpening("");
    }
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    await once("name", () => saveNameOnce());
  }

  async function saveNameOnce() {
    setStatus("");
    const response = await send(forHousehold("/api/household", activeId), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: nameInput }),
    });
    const payload = await response.json().catch(() => ({}));
    setStatusBad(!response.ok);
    if (!response.ok) return setStatus(customerMessage(payload.error, "Could not rename the household. Please try again in a moment."));
    setStatus("Household name saved.");
    await refresh();
  }

  async function saveCurrency(event: FormEvent) {
    event.preventDefault();
    await once("currency", () => saveCurrencyOnce());
  }

  async function saveCurrencyOnce() {
    setCurrencyStatus("");
    const response = await send(forHousehold("/api/household", activeId), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ currency: currencyInput }),
    });
    const payload = await response.json().catch(() => ({}));
    setCurrencyBad(!response.ok);
    if (!response.ok) return setCurrencyStatus(customerMessage(payload.error, "Could not save the currency. Please try again in a moment."));
    setCurrencyStatus((payload.withdrawn ? "Saved. Amounts that used your previous choice are no longer shown. " : "Saved. ")
      + "Documents you upload from now on use it. For a document already uploaded, choose Read again on the Documents page.");
    await refresh();
  }

  async function deleteHousehold() {
    setDeleteError("");
    setNeedsReauth(false);
    setDeleting(true);
    try {
      const response = await send(forHousehold("/api/household", activeId), {
        method: "DELETE",
        // Deleting everything a household holds can take longer than a save.
        timeoutMs: 120_000,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmName }),
      });
      if (response.status === 401) {
        setNeedsReauth(true);
        return;
      }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setDeleteError(customerMessage(payload.error, "Could not delete this household. Please try again in a moment."));
        return;
      }
      // Everything this household owned -- including this page's own data
      // -- is gone the instant this succeeds. Every household page would
      // now fail, so land on a confirmation with the real next steps.
      rememberJustDeleted();
      window.location.href = "/household/deleted";
    } finally {
      setDeleting(false);
    }
  }

  if (!loaded && !loadFailed) return <div className="page"><p className="lead" role="status">Loading your household…</p></div>;

  return (
    <div className="page">
      <header className="page-header compact">
        <div>
          <h1><span className="title-icon"><Icon name="family"/></span>Account settings</h1>
        </div>
      </header>
      <AccountTabs />

      {loadFailed && <div className="alert error" role="alert" data-testid="household-load-failed">{loaded ? <strong>This page may be out of date.</strong> : <strong>Your household couldn&rsquo;t be loaded.</strong>}<span> {loaded ? "" : "Nothing in it has changed. "}Refresh the page in a moment.</span></div>}

      {householdName !== null && (
        <>
          {households.length > 1 && (
            <section className="section" data-testid="your-households">
              <div className="section-heading"><div><h2>Your households</h2></div></div>
              <p className="lead">Your account is in more than one household. Each keeps its own family, documents and answers.{households.filter((h) => h.role === "owner").length === 1 && households.some((h) => h.role === "owner" && h.empty) && households.some((h) => h.role === "member") && " The one you own came with your account."}</p>
              <ul className="household-list">
                {households.map((h) => (
                  <li key={h.householdId} data-open={h.householdId === activeId ? "true" : undefined}>
                    <span><strong>{h.name}</strong><small>{h.role === "owner" ? "You are the owner" : "You are a member"}{h.role === "owner" && h.empty ? ". Nothing in it yet" : ""}</small></span>
                    {h.householdId === activeId
                      ? <span className="household-open-now">Open now</span>
                      : <button type="button" className="button secondary" disabled={!!opening} onClick={() => void openHousehold(h.householdId)}>{opening === h.householdId ? "Opening\u2026" : <>Open<span className="sr-only"> {h.name}</span></>}</button>}
                  </li>
                ))}
              </ul>
              {openError && <div className="alert error" role="alert" style={{ marginTop: 12 }}>{openError}</div>}
            </section>
          )}

          <section className="section">
            <div className="section-heading"><div><h2>Household name</h2></div></div>
            <form onSubmit={saveName} className="profile-add-grid">
              <div className="field"><label htmlFor="hh-name">Name</label><input id="hh-name" value={nameInput} onChange={(e) => setNameInput(e.target.value)} maxLength={200} required disabled={!isOwner} /></div>
              {isOwner && <button className="button primary" type="submit" disabled={!nameInput.trim() || nameInput.trim() === householdName} aria-busy={sending.has("name") || undefined}>{sending.has("name") ? "Saving\u2026" : "Save name"}</button>}
            </form>
            {!isOwner && <p className="lead" style={{ marginTop: 8 }}>Only the household owner can change its name.</p>}
            {status && <div className={`upload-status${statusBad ? " error" : ""}`} role={statusBad ? "alert" : "status"} data-testid="name-status">{status}</div>}
          </section>

          <section className="section" data-testid="household-currency">
            <div className="section-heading"><div><h2>Policy currency</h2></div></div>
            <p className="lead">Amounts printed with only “$” or no currency are read in this currency. A currency printed in the document, such as S$ or US$, comes first.{!currencySaved&&" Until you choose, DearPolicy doesn\u2019t assume one."}</p>
            <form onSubmit={saveCurrency} className="profile-add-grid">
              <div className="field"><label htmlFor="hh-currency">Currency</label>
                <select id="hh-currency" value={currencyInput} onChange={(e) => setCurrencyInput(e.target.value)} disabled={!isOwner}>
                  {!currencySaved && <option value="" disabled>Choose your currency…</option>}
                  {[...HOUSEHOLD_CURRENCIES, NO_HOUSEHOLD_CURRENCY].map((c) => <option key={c} value={c}>{HOUSEHOLD_CURRENCY_LABELS[c]}</option>)}
                </select>
              </div>
              {isOwner && <button className="button primary" type="submit" disabled={!currencyInput || currencyInput === currencySaved} aria-busy={sending.has("currency") || undefined}>{sending.has("currency") ? "Saving\u2026" : "Save currency"}</button>}
            </form>
            {!isOwner && <p className="lead" style={{ marginTop: 8 }}>Only the household owner can change its currency.</p>}
            {currencyStatus && <div className={`upload-status${currencyBad ? " error" : ""}`} role={currencyBad ? "alert" : "status"} data-testid="currency-status">{currencyStatus}</div>}
          </section>

          {isOwner && <ReadingChoice household={activeId} />}

          {isOwner && <HouseholdExportPanel household={activeId} />}

          {isOwner && (
            <section className="section danger-zone">
              <div className="section-heading"><div><h2>Delete this household</h2></div></div>
              <p className="lead">
                This deletes every family member, document, claim and chat in this household. It can&apos;t be undone. You can download a copy first, above.
                To confirm, type your household&apos;s name below exactly as it is saved: <strong>{householdName}</strong>
              </p>
              <div className="profile-add-grid">
                <div className="field"><label htmlFor="hh-delete-confirm">Type the household name to confirm</label><input id="hh-delete-confirm" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={householdName ?? ""} /></div>
                <button className="button secondary danger" disabled={confirmName.trim() !== householdName || deleting} onClick={deleteHousehold}>
                  {deleting ? "Deleting…" : "Permanently delete household"}
                </button>
              </div>
              {deleteError && <div className="alert error" role="alert" style={{ marginTop: 12 }}>{deleteError}</div>}
              {needsReauth && (
                <div className="document-warning" style={{ marginTop: 12 }}>
                  Please sign in again to confirm it&apos;s you before continuing. <Link href={`/login?next=${encodeURIComponent("/household")}`}>Sign in again</Link>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* The person's own sign-in, whichever household is open and whatever their role in it. */}
      <section className="section" data-testid="account-sign-in">
        <div className="section-heading"><div><h2>Your sign-in</h2></div></div>
        {selfEmail && <p className="lead">You&apos;re signed in as <strong style={{ overflowWrap: "anywhere" }}>{selfEmail}</strong>.</p>}
        {passwordChanged && <div className="upload-status" role="status" data-testid="password-changed">Your password has been changed.</div>}
        <p style={{ marginTop: 12 }}><Link className="button secondary" href="/update-password?from=settings">Change password</Link></p>
      </section>
    </div>
  );
}
