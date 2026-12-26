"use client";
import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTypedEarly } from "@/components/use-typed-early";
import { useRouter } from "next/navigation";
import { customerMessage } from "@/components/customer-text";
import { safeInviteNext } from "@/lib/auth/invite-return";
import { NO_CONNECTION_MESSAGE, send } from "@/components/customer-fetch";
import { rememberInvite, rememberedInvite } from "@/components/device-memory";
import { useFocusBack } from "@/components/use-focus-back";
import { HOUSEHOLD_CURRENCIES, HOUSEHOLD_CURRENCY_LABELS, NO_HOUSEHOLD_CURRENCY } from "@/lib/documents/household-currency-options";

export default function UpdatePasswordPage({ searchParams }: { searchParams: Promise<{ from?: string | string[]; first?: string | string[]; next?: string | string[] }> }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [householdName, setHouseholdName] = useState("");
  // Compulsory, as at sign-up (DC 18 Nov): nothing is chosen for the person.
  const [currency, setCurrency] = useState("");
  useTypedEarly({ "up-current": setCurrentPassword, "up-password": setPassword, "up-household": setHouseholdName, "up-currency": setCurrency });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const holdFocus = useFocusBack(busy);
  // Opened from Account settings by someone already signed in (not from an emailed link): they go back there afterwards.
  // Known from the first paint, so the Current password box doesn't arrive, and take over, while someone is typing.
  const params = use(searchParams);
  const fromSettings = params.from === "settings";
  // An invited person whose emailed link has just made their household (lib/auth/finish-email-link.ts). Its name and
  // currency are asked here, once; someone going on to join another household is asked for neither.
  // Reopened later, or with Back, by someone whose household is set up or belongs to somebody else: an ordinary change of
  // password. The server holds to the same rule when it saves (app/api/household).
  const [setUp, setSetUp] = useState(false);
  const first = params.first === "1" && !setUp;
  useEffect(() => {
    if (params.first !== "1") return;
    let gone = false;
    void (async () => {
      const response = await send("/api/household", { cache: "no-store" });
      const data = response.ok ? await response.json().catch(() => null) : null;
      const mine = data?.memberships?.some((m: { householdId: string; role: string }) => m.householdId === data.activeHouseholdId && m.role === "owner");
      // Left before choosing a password, and finished later from the reminder: still on their way to that household. Not
      // once they have one: reached with Back after joining, the used invitation was kept again (Test engineer 1, PR 1608).
      const joining = safeInviteNext(typeof params.next === "string" ? params.next : null);
      if (!gone && joining && (!data || data.choosePassword)) rememberInvite(joining);
      if (!gone && data?.activeHouseholdId && (!mine || data.activeHouseholdCurrency)) setSetUp(true);
    })();
    return () => { gone = true; };
  }, [params.first, params.next]);
  const askHousehold = first && !safeInviteNext(typeof params.next === "string" ? params.next : null);
  // Saved by an earlier press whose other half failed: the next press sends only the rest.
  const [passwordSaved, setPasswordSaved] = useState(false);
  // The household kept other details than the ones on the page: said before going on, never passed over.
  const [kept, setKept] = useState<{ name: string; currency: string } | null>(null);
  const keptHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (kept) keptHeading.current?.focus(); }, [kept]);
  const [timedOut, setTimedOut] = useState(false);
  // The server decides who must give their current password (app/api/auth/update-password): anyone not arriving from
  // an emailed link. From settings the field is there from the start; otherwise it appears when the server asks.
  const [serverAsksCurrent, setServerAsksCurrent] = useState(false);
  const askCurrent = fromSettings || serverAsksCurrent;
  const currentRef = useRef<HTMLInputElement>(null);
  // An earlier press whose answer never came back.
  const unanswered = useRef("");
  useEffect(() => { if (serverAsksCurrent) currentRef.current?.focus(); }, [serverAsksCurrent]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    holdFocus();
    setBusy(true);
    setError("");
    setTimedOut(false);
    try {
      if (!passwordSaved && !(await savePassword())) return;
      if (askHousehold) {
        setPasswordSaved(true);
        const response = await send("/api/household", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ firstSetUp: true, currency, name: householdName }) });
        // 403: this household belongs to someone else, who sets both.
        if (!response.ok && response.status !== 403) {
          const { noConnection, error: said } = await response.json().catch(() => ({ noConnection: false, error: "" }));
          setError(noConnection === true
            ? "Your password is saved. We didn\u2019t hear back about your household\u2019s details, so they may be saved too. Please try again."
            : `Your password is saved, but we couldn\u2019t save your household\u2019s details. ${customerMessage(said, "Please try again.")}`);
          return;
        }
        // Already set up, for example by an earlier press whose answer was lost. Different choices made since are not
        // saved here, so the person is told what their household has (Test engineer, PR 1492).
        if (response.ok && (await response.json().catch(() => ({}))).applied !== true) {
          const now = await send("/api/household", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
          if (!now?.activeHouseholdCurrency) {
            setError("Your password is saved, but we couldn\u2019t check your household\u2019s details. Please try again.");
            return;
          }
          const name = householdName.trim();
          if (now.activeHouseholdCurrency !== currency || (name && name !== now.activeHouseholdName)) {
            setKept({ name: now.activeHouseholdName ?? "", currency: now.activeHouseholdCurrency });
            return;
          }
        }
      }
      goOn();
    } catch {
      setError("We couldn't change your password. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  /** True once the password is saved; otherwise the reason is on the page. */
  const savePassword = async (): Promise<boolean> => {
    // The same password again after a lost answer: if it turns out to be saved, the link's permission is used up.
    const again = unanswered.current === password;
    const attempt = async (body: { password: string; currentPassword?: string }) => {
      const response = await send("/api/auth/update-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(again ? { ...body, again } : body) });
      return { response, data: await response.json().catch(() => ({})) };
    };
    let { response, data } = await attempt(askCurrent ? { password, currentPassword } : { password });
    // From an emailed link (setting up, or a reset), and the answer to an earlier press of this very password was lost. If
    // that press saved it, it is the current password now: the server says so, or asks for the current one and then says so.
    const retried = !fromSettings && again;
    const asked = first && data.reasonCode === "CURRENT_PASSWORD_REQUIRED";
    if (retried && !first && data.reasonCode === "CURRENT_PASSWORD_REQUIRED") {
      const proof = await attempt({ password, currentPassword: password });
      // Anything else leaves the first answer standing: this person is asked for the current password they haven't been asked for yet.
      if (proof.response.ok || proof.data.reasonCode === "SAME_PASSWORD") ({ response, data } = proof);
    }
    // Whatever is typed now, the password that may have been saved is the one from the unanswered press (Critic, PR 1515).
    if (asked && unanswered.current) ({ response, data } = await attempt({ password, currentPassword: unanswered.current }));
    if (!response.ok) {
      if (retried && data.reasonCode === "SAME_PASSWORD") return true;
      // The link's time to set a first password has passed, and no earlier press saved one. There is no current password
      // to ask for (nobody was ever told it), so only a new link helps. Any other refusal keeps its own reason.
      if (asked && (data.reasonCode === "CURRENT_PASSWORD_REQUIRED" || data.reasonCode === "CURRENT_PASSWORD_WRONG")) {
        setTimedOut(true);
        setError(`We couldn\u2019t save your password, because the link you opened has run out. Send yourself a new one to set it.${askHousehold ? "" : " Then open your invitation again to join."}`);
        return false;
      }
      if (data.reasonCode === "CURRENT_PASSWORD_REQUIRED") setServerAsksCurrent(true);
      // The answer can be lost after the password was changed. The next press then meets a refusal that makes no
      // sense on its own (the current password "isn't right", or the new one "should be different"), so that press
      // says what may have happened (Critic, PR 1437). 502 is a page that is not ours: nothing reached the server.
      if (data.noConnection === true) {
        if (response.status !== 502) unanswered.current = password;
        setError(response.status === 504 ? "We didn\u2019t hear back, so your password may already have changed. Try signing in with the new one." : NO_CONNECTION_MESSAGE);
        return false;
      }
      if (unanswered.current && response.status === 400) {
        setError(`${customerMessage(data.error, "We couldn't change your password.")} If your last try went through, your password has already changed: try signing in with the new one.`);
        return false;
      }
      setError(customerMessage(data.error, fromSettings ? "We couldn't change your password. Sign out, sign in again, then try once more." : "We couldn't change your password. The link may have expired. Ask for a new one from “Forgot your password?” on the sign-in page."));
      return false;
    }
    return true;
  };

  const goOn = () => {
    // An invited person setting their first password goes on to join (lib/auth/invite-return.ts); anyone else, home.
    let next: string | null = null;
    try { next = safeInviteNext(new URLSearchParams(window.location.search).get("next")); } catch { /* home */ }
    // The reset link says nothing of the invitation they were joining when they found they had forgotten their password.
    if (!fromSettings) next ??= rememberedInvite();
    if (!next && fromSettings) {
      // Read once by Account settings to say the password changed (a flag in the address could be opened by anyone).
      try { window.sessionStorage.setItem("dearpolicy.passwordChanged", "1"); } catch { /* no banner */ }
      next = "/household";
    }
    router.push(next ?? "/");
    router.refresh();
  };

  if (kept) return (
    <div className="page" style={{ maxWidth: 420, paddingTop: 96 }}>
      <div className="folder-face"><span className="folder-tab" aria-hidden="true">Your family&rsquo;s policies</span><h1 ref={keptHeading} tabIndex={-1} aria-describedby="setup-kept">You&rsquo;re set up</h1></div>
      <div className="field">
        <p className="alert" id="setup-kept" data-testid="setup-kept">Your household was already saved as &ldquo;{kept.name}&rdquo;, with this policy currency: {(HOUSEHOLD_CURRENCY_LABELS as Record<string, string>)[kept.currency] ?? kept.currency}. Your latest changes weren&rsquo;t saved. You can change both in Account settings.</p>
        <Link className="button primary" href="/household">Open Account settings</Link>
        <p className="auth-links"><Link href="/">Go to Home</Link></p>
      </div>
    </div>
  );

  return (
    <div className="page" style={{ maxWidth: 420, paddingTop: 96 }}>
      <div className="folder-face"><span className="folder-tab" aria-hidden="true">Your family&rsquo;s policies</span><h1>{first ? "Finish setting up" : fromSettings ? "Change your password" : "Set a new password"}</h1>
        {first && <p className="lead" data-testid="first-password-lead">Your email is confirmed. Choose the password you&rsquo;ll sign in with from now on. Any password you typed before no longer works.</p>}
      </div>
      <form onSubmit={submit} className="field">
        {askCurrent && (
          <>
            <label htmlFor="up-current">Current password</label>
            <input id="up-current" autoFocus={fromSettings} ref={currentRef} type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            {/* Someone whose emailed link has gone stale, or who has forgotten it, is not left stuck here. */}
            <p className="auth-links" style={{ marginBottom: 12 }} data-testid="update-password-forgot"><Link href="/reset-password">Forgot your current password?</Link></p>
          </>
        )}
        <label htmlFor="up-password">{first ? "Password" : "New password"}</label>
        <input
          id="up-password"
          type="password"
          autoComplete="new-password"
          autoFocus={!fromSettings}
          value={password}
          readOnly={passwordSaved}
          aria-describedby="up-password-hint"
          onChange={(e) => setPassword(e.target.value)}
        />
        <p id="up-password-hint" style={{ fontSize: 13, opacity: 0.75, marginTop: 4 }}>{passwordSaved ? "Saved." : "At least 8 characters."}</p>
        {askHousehold && <>
          <label htmlFor="up-household" style={{ marginTop: 12 }}>Household name (optional)</label>
          <p className="field-hint" style={{ marginTop: 0 }}>For example, &ldquo;The Tan family&rdquo; or your own name. You can change it later.</p>
          <input id="up-household" type="text" maxLength={200} value={householdName} onChange={(e) => setHouseholdName(e.target.value)} />
          <label htmlFor="up-currency" style={{ marginTop: 12 }}>Policy currency</label>
          <p id="up-currency-hint" className="field-hint" style={{ marginTop: 0 }}>Used only for amounts a document prints without a currency. A currency the document prints always comes first. You can change it later in Account settings.</p>
          <select id="up-currency" required value={currency} onChange={(e) => setCurrency(e.target.value)} aria-describedby="up-currency-hint">
            <option value="" disabled>Choose a currency…</option>
            {[...HOUSEHOLD_CURRENCIES, NO_HOUSEHOLD_CURRENCY].map((code) => <option value={code} key={code}>{HOUSEHOLD_CURRENCY_LABELS[code]}</option>)}
          </select>
        </>}
        {error ? (
          <div className="alert error" role="alert">
            {error}
          </div>
        ) : null}
        {timedOut && <p className="auth-links"><Link href="/reset-password">Send a new link</Link></p>}
        <button className="button primary" type="submit" aria-busy={busy} disabled={busy || password.length < 8 || (askCurrent && !currentPassword) || (askHousehold && !currency)} style={{ marginTop: 10 }}>
          {busy ? "Saving…" : first ? "Save and continue" : "Save new password"}
        </button>
        {askHousehold && !busy && password.length >= 8 && !currency ? <p className="field-hint">Choose your policy currency to continue.</p> : null}
        {fromSettings && <p className="auth-links" data-testid="update-password-back"><Link href="/household">Back to Account settings</Link></p>}
      </form>
    </div>
  );
}
