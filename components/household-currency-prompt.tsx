"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { forHousehold } from "@/components/for-household";
import { send } from "@/components/customer-fetch";
import { lastHouseholdOpened, rememberedInvite } from "@/components/device-memory";
import { OpenedElsewhere } from "@/components/opened-elsewhere";
import { hasNoHousehold, openNoHousehold } from "@/components/no-household";
import { customerMessage } from "@/components/customer-text";
import { HOUSEHOLD_CURRENCIES, HOUSEHOLD_CURRENCY_LABELS, NO_HOUSEHOLD_CURRENCY } from "@/lib/documents/household-currency-options";

type HouseholdState = { activeHouseholdId: string | null; activeHouseholdName?: string | null; activeHouseholdCurrency: string | null; lastOpenGone?: boolean; currencySettingAvailable?: boolean; memberships?: Array<{ householdId: string; role: string }>; choosePassword?: "here" | "link" };

/**
 * The policy currency is compulsory (DC 18 Nov 2026). New households choose it at sign-up (app/signup/SignupForm.tsx).
 * A household that has none (made before that, or through an emailed link or a fresh start) is asked here, at the top
 * of every household page, until its owner chooses. It can't be dismissed. Only an owner can choose, as in Account
 * settings, so a member sees nothing. The choice only ever fills amounts a document prints without any currency; a
 * printed currency always comes first (lib/documents/household-currency.ts).
 */
export function HouseholdCurrencyPrompt({ needsHousehold, asksCurrency = true }: { /** The page shows a household's things, so someone in none is sent to start one. Learn reads the same without. */ needsHousehold: boolean; /** Account settings has its own currency section. */ asksCurrency?: boolean }) {
  const [needed, setNeeded] = useState(false);
  const [asksFor, setAsksFor] = useState<string | null>(null);
  // The household last open here is no longer theirs, and this one opened instead.
  const [openedInstead, setOpenedInstead] = useState<{ id: string; name: string } | null>(null);
  const [shown, setShown] = useState<{ id: string; name: string; before: string | null } | null>(null);
  const [choosePassword, setChoosePassword] = useState<"here" | "link" | null>(null);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Read before asking: another tab can open a household while the answer is on its way.
    const before = lastHouseholdOpened();
    void (async () => {
      try {
        const response = await send("/api/household", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as HouseholdState;
        if (!cancelled && needsHousehold && hasNoHousehold(data)) { openNoHousehold(); return; }
        if (!cancelled && needsHousehold && data.activeHouseholdId) setShown({ id: data.activeHouseholdId, name: data.activeHouseholdName ?? "", before });
        if (!cancelled && data.choosePassword) setChoosePassword(data.choosePassword);
        // The page where they choose the password asks the currency too.
        if (!asksCurrency || data.choosePassword === "here") return;
        const owner = data.memberships?.some((m) => m.householdId === data.activeHouseholdId && m.role === "owner");
        if (!cancelled && data.lastOpenGone && data.activeHouseholdId) setOpenedInstead({ id: data.activeHouseholdId, name: data.activeHouseholdName ?? "" });
        // Nobody is asked before the setting can be stored (Critic #534 M1).
        if (!cancelled && data.currencySettingAvailable && data.activeHouseholdId && owner && !data.activeHouseholdCurrency) { setAsksFor(data.activeHouseholdId); setNeeded(true); }
      } catch { /* nothing shown when it can't be read */ }
    })();
    return () => { cancelled = true; };
  }, [needsHousehold, asksCurrency]);

  // Documents already uploaded were read before the choice (Test engineer #534 L1): said once, in place of the box.
  const gone = <>{shown && <OpenedElsewhere shown={shown} before={shown.before} />}{choosePassword && <NoPasswordYet how={choosePassword} />}{openedInstead && <LastHouseholdGone opened={openedInstead} onDone={() => setOpenedInstead(null)} />}</>;
  if (saved) return <>{gone}<p className="alert currency-prompt saved" role="status" data-testid="household-currency-saved">Saved. For documents you uploaded before, choose Read again on each one to use this currency.</p></>;
  if (!needed) return gone;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!choice) return;
    setBusy(true);
    setError("");
    try {
      const response = await send(forHousehold("/api/household", asksFor), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ currency: choice }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) { setError(customerMessage(payload.error, "Could not save the currency. Please try again in a moment.")); return; }
      // Nothing on the page changes: the choice is used when a document is read (lib/rag/ingest.ts), and a household with
      // no choice before has no amount that took one. So no reload, and nothing typed on the page is lost (Critic #534).
      setNeeded(false);
      setSaved(true);
    } catch {
      setError("Could not save the currency. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (<>
    {gone}
    <section className="alert currency-prompt" aria-labelledby="currency-prompt-title" data-testid="household-currency-prompt">
      <div className="currency-prompt-text">
        <p><strong id="currency-prompt-title">Choose your policy currency</strong></p>
        <p>DearPolicy uses it only for amounts a document prints without a currency. A currency the document prints always comes first. You can change it later in Account settings.</p>
      </div>
      <form onSubmit={save} className="currency-prompt-form">
        <select aria-label="Policy currency" value={choice} onChange={(e) => setChoice(e.target.value)} required>
          <option value="" disabled>Choose a currency…</option>
          {[...HOUSEHOLD_CURRENCIES, NO_HOUSEHOLD_CURRENCY].map((code) => <option value={code} key={code}>{HOUSEHOLD_CURRENCY_LABELS[code]}</option>)}
        </select>
        <button className="button primary" type="submit" disabled={!choice || busy}>{busy ? "Saving…" : "Use this currency"}</button>
      </form>
      {error ? <p role="alert" className="currency-prompt-error">{error}</p> : null}
    </section>
  </>);
}

/** Someone removed from a household met an empty app that asked for a currency, with no word about the family that had been
 * there a moment ago. Why it happened is not known here (removed, deleted, or left on another device), so it isn't said. */
function LastHouseholdGone({ opened, onDone }: { opened: { id: string; name: string }; onDone: () => void }) {
  const close = () => {
    onDone();
    // Remembers the household open now, so this is said once. If that is lost, it is said again on the next page.
    void send("/api/household/switch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ householdId: opened.id }) });
  };
  return (
    <div className="alert currency-prompt" role="status" data-testid="last-household-gone">
      <div className="currency-prompt-text">
        <p><strong>You&rsquo;re no longer in the household you had open here</strong></p>
        <p>Its family and documents can&rsquo;t be shown to you now. If you should still be in it, ask its owner to invite you again.{opened.name ? <> The household open now is &ldquo;{opened.name}&rdquo;.</> : null}</p>
      </div>
      <button type="button" className="button secondary" onClick={close}>OK</button>
    </div>
  );
}

/** Invite-only sign-up replaces the password typed before the emailed link was opened. Someone who left "Finish setting
 * up" there was signed in, but the password they remembered no longer worked and nothing said so. */
function NoPasswordYet({ how }: { how: "here" | "link" }) {
  const invited = rememberedInvite();
  return (
    <div className="alert currency-prompt" role="status" data-testid="no-password-yet">
      <div className="currency-prompt-text">
        <p><strong>Choose your password</strong></p>
        <p>You need one to sign in next time. The password you typed when you signed up no longer works.{how === "link" ? " We\u2019ll email you a link to choose a new one." : ""}</p>
      </div>
      <Link className="button primary" href={how === "here" ? `/update-password?first=1${invited ? `&next=${encodeURIComponent(invited)}` : ""}` : "/reset-password"}>{how === "here" ? "Choose a password" : "Get a link"}</Link>
    </div>
  );
}
