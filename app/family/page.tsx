"use client";

import { relationshipLabel } from "@/lib/family/relationship-label";
import { ageWords } from "@/lib/family/age-words";
import { removeLinkedWarning, type LinkedDocument } from "@/lib/family/remove-linked";
import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTypedEarly } from "@/components/use-typed-early";
import { customerMessage } from "@/components/customer-text";
import { AccountTabs } from "@/components/account-tabs";
import { Icon } from "@/components/icons";
import { HouseholdAccess, LEFT_HOUSEHOLD } from "@/components/household-access";
import { OwnerOnlyNote, useCanManageHousehold } from "@/components/household-role";
import { profileGaps, PROFILE_GAP_FIELD } from "@/lib/household/member-profile";
import { forHousehold } from "@/components/for-household";
import { ANOTHER_HOUSEHOLD_MESSAGE } from "@/lib/household/another-household-message";
import { NO_CONNECTION_MESSAGE, send } from "@/components/customer-fetch";
import { useSending } from "@/components/use-sending";

type Member = {
  id: string; display_name: string; relationship: string; date_of_birth: string | null;
  preferred_name: string | null; notes: string | null; policy_count: number;
  /** The documents this person is still on, by their Documents name (GET /api/family). Optional: an older server sends none. */
  documents?: LinkedDocument[];
  /** female, male or unspecified (chose not to say); null when not answered yet. */
  sex?: string | null;
};

// In-law values are stored with their words ("daughter-in-law"), so the chat's memberRelation reads them as in-laws.
const RELATIONSHIPS = ["self","spouse","parent","child","sibling","grandparent","grandchild","parent-in-law","son-in-law","daughter-in-law","helper","dependant","other"];
/** How a relationship reads on screen ("self" is the person using DearPolicy). */
// Relationships are the owner's: "self" is the owner, so an invited member reads "Household owner", never "Me"
// (new-household score round 8).
const SEXES: [string, string][] = [["female", "Female"], ["male", "Male"], ["unspecified", "Prefer not to say"]];
const sexLabel = (s: string | null | undefined) => SEXES.find(([v]) => v === s)?.[1] ?? null;
/** "a, b and c" */
function listWords(words: string[]) { return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`; }

/** The marker on a required field's label. Screen readers hear "required" from the field itself. */
const Req = () => <span className="field-required" aria-hidden="true">*</span>;
/** A field's own "Required" line, shown only after Add or Save was pressed with it empty. */
const Missing = ({ id, show }: { id: string; show: boolean }) => show ? <small className="error" id={`${id}-error`}>Required</small> : null;
/** Ties a field to its "Required" line while it shows. */
const invalid = (id: string, show: boolean) => show ? { "aria-invalid": true as const, "aria-describedby": `${id}-error` } : {};

/** Focuses a field once React has drawn its "Required" mark, so a screen reader announces the field with it. */
function focusAfterRender(id: string) { requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(id)?.focus())); }

/** Today as YYYY-MM-DD in the person's own time zone (a birth date can't be later). */
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The details a card can change. */
const EDITED = ["display_name", "relationship", "date_of_birth", "preferred_name", "sex"] as const;

/** The server's words for a person it has no record of (app/api/family/[id]/route.ts). Other 404s, such as a sign-in that has
 * lost its household or a page that is not ours, say nothing about the person. */
const NOT_FOUND = "Family member not found";

export default function FamilyPage() {
  // Only the household owner adds, edits or removes family members (components/household-role).
  const canManage = useCanManageHousehold();
  // Set after hydration: the server's "today" (and time zone) can differ.
  const [today, setToday] = useState<string | undefined>(undefined);
  useEffect(() => { setToday(todayIso()); }, []);
  // Set when this person has just left a household (components/household-access.tsx).
  const [left, setLeft] = useState(false);
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(LEFT_HOUSEHOLD) !== "1") return;
      window.sessionStorage.removeItem(LEFT_HOUSEHOLD);
      setLeft(true);
    } catch { /* no message */ }
  }, []);
  const [family, setFamily] = useState<Member[]>([]);
  /** The household this list is of: every change says so, and is refused if another one is open by then. */
  const household = useRef<string | null>(null);
  const [baseline, setBaseline] = useState<Record<string, Member>>({});
  const [name, setName] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  useEffect(() => { if(new URLSearchParams(window.location.search).get("add")==="1") setAddOpen(true); }, []);
  // No default: a guessed "parent" was silently saved for people added in a hurry.
  const [relationship, setRelationship] = useState("");
  const [dob, setDob] = useState("");
  const [preferred, setPreferred] = useState("");
  const [sex, setSex] = useState("");
  useTypedEarly({ "fm-new-name": setName, "fm-new-relationship": setRelationship, "fm-new-dob": setDob, "fm-new-preferred": setPreferred });
  /** Add was pressed with a field empty: each empty field now says "Required" (until it is filled). */
  const [newTried, setNewTried] = useState(false);
  /** Save was pressed on these people with a detail empty: each empty field now says "Required". */
  const [editTried, setEditTried] = useState<Record<string, boolean>>({});
  /** Whether a sex can be saved yet (the database update for it is in place). Until then it is not asked for. */
  const [sexField, setSexField] = useState(false);
  /** The family list (and whether a sex can be saved) has loaded: until then the form can't know which fields it needs. */
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  /** The list really came back (an error answer leaves the people unknown, so nothing may be said about who is on file). */
  const [listKnown, setListKnown] = useState(false);
  const [status, setStatus] = useState("");
  // The household's first person was just added: the page says what to do next, so the first-day path never stops here.
  const [firstAdded, setFirstAdded] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  /** The person the last save or removal was about, so its outcome is also shown on their card (not only at the top). */
  const [statusFor, setStatusFor] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  // The first person's next step sits above the add form (the form is for someone else) and is brought into view once,
  // since Add was pressed below it (new-household score round 11).
  const nextStep = useRef<HTMLParagraphElement>(null);
  /** The message is about a person who is no longer listed (removed), so there is no card to show it on. */
  const offList = !!statusFor && !family.some((m) => m.id === statusFor);
  const offListLine = useRef<HTMLDivElement>(null);
  useEffect(() => { if (offList && status) offListLine.current?.scrollIntoView({ block: "center" }); }, [offList, status]);
  const showNextStep = firstAdded && !statusFor && status === "Family member added.";
  useEffect(() => { if (showNextStep) nextStep.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); }, [showNextStep]);
  /** Whose details are open for editing: the card shows who they are first, and the form only when asked for. */
  const [editing, setEditing] = useState<string | null>(null);
  const [sending, once] = useSending();
  // An Add that got no answer: who it was for, and who was on the list then.
  const unanswered = useRef<{ name: string; dob: string; ids: string[] } | null>(null);

  /** The list as it stands when an answer arrives, not as it was when the question was asked. */
  const latest = useRef({ family, baseline });
  useEffect(() => { latest.current = { family, baseline }; });

  /** Reads of the list and confirmed changes, numbered in order, and the last one the page shows. An answer to a read
   * asked before that one is out of date and not used: a slow one put a person who had just been removed back on the
   * page (Test engineer, PR 1440). */
  const asked = useRef(0), shows = useRef(0);
  const changed = () => { shows.current = ++asked.current; };

  async function refresh() {
    const read = ++asked.current;
    // Through send(): a read that never answers ends after its time limit instead of saying "Loading" for good.
    const response = await send("/api/family");
    const data = await response.json().catch(() => ({}));
    // An answer that is not the list (a server error, a sign-in that ended) is not an empty family: read as one, a
    // household with people on file saw none and a live Add form, which invites adding everyone again (Critic, PR 1420).
    if (!response.ok || !Array.isArray(data.family)) throw new Error("family list not loaded");
    if (read < shows.current) return;
    shows.current = read;
    const members: Member[] = data.family;
    household.current = typeof data.householdId === "string" ? data.householdId : null;
    // What is typed on a card but not saved yet stays: saving or removing one person re-reads the list, and that used to
    // throw away an edit under way on another (Critic, PR 1440).
    const { family: shown, baseline: last } = latest.current;
    setFamily(members.map((m) => {
      const mine = shown.find((s) => s.id === m.id), was = last[m.id];
      if (!mine || !was) return m;
      const typed = EDITED.filter((f) => (mine[f] ?? null) !== (was[f] ?? null));
      return typed.length ? { ...m, ...Object.fromEntries(typed.map((f) => [f, mine[f]])) } : m;
    }));
    setSexField(data.profile?.sexField === true);
    setListKnown(Array.isArray(data.family));
    setLoaded(true);
    setBaseline(Object.fromEntries(members.map((m) => [m.id, m])));
  }
  // The first read can fail (no connection): the page said nothing and the Add button stayed off for good.
  useEffect(() => { void refresh().catch(() => setLoadFailed(true)); }, []);

  /** A change the server has confirmed shows at once, not only when the list is read again: that read can fail, and the
   * page then said "added" with nobody new, or kept a removed person who could be edited (Test engineer, PR 1420). */
  function keep(member: Member) {
    changed();
    setFamily((items) => items.some((m) => m.id === member.id) ? items : [...items, member]);
    setBaseline((all) => ({ ...all, [member.id]: member }));
  }
  function drop(id: string) { changed(); setFamily((items) => items.filter((m) => m.id !== id)); setEditing((e) => e === id ? null : e); }

  async function add(event: FormEvent) {
    event.preventDefault();
    await once("add", () => addOnce());
  }

  async function addOnce() {
    setStatus(""); setStatusFor(null); setStatusIsError(false); setFirstAdded(false);
    const empty = newEmpty.find(([, isEmpty]) => isEmpty);
    if (empty) { setNewTried(true); focusAfterRender(`fm-new-${empty[0]}`); return; }
    // Everything from here to the saved line is a problem, so it is shown as one (it used to show in the "saved" green).
    setStatusIsError(true);
    if (dob > todayIso()) return setStatus("A date of birth can't be in the future.");
    if (dob < "1900-01-01") return setStatus("Check the year of that date of birth.");
    const wasFirst = listKnown && family.length === 0;
    const added = async (person?: Member) => { if (person?.id && person.display_name) keep(person); unanswered.current = null; setName(""); setDob(""); setPreferred(""); setSex(""); setRelationship(""); setNewTried(false); setStatusIsError(false); setStatus("Family member added."); setFirstAdded(wasFirst); await refresh().catch(() => {}); };
    // The last Add got no answer. It may still have reached the server (only the answer was lost), and sending it again
    // would add the same person twice, with documents then linked to one or the other. So the list is read first: if
    // the person is there, they were added; if the list cannot be read either, nothing is sent (Test engineer, PR 1409).
    const before = unanswered.current, shown = household.current;
    if (before) {
      const list = await send("/api/family");
      const data = await list.json().catch(() => ({}));
      if (!list.ok || !Array.isArray(data.family)) return setStatus(customerMessage(data.error, NO_CONNECTION_MESSAGE));
      // The list is of the household open now. If that is another one, it says nothing about the last press (the same
      // person can be in both), and what is typed now belongs to the household on screen, not to that one.
      if (shown && data.householdId && data.householdId !== shown) return setStatus(ANOTHER_HOUSEHOLD_MESSAGE);
      const arrived = (data.family as Member[]).find((m) => !before.ids.includes(m.id) && m.display_name === before.name && (m.date_of_birth ?? "").slice(0, 10) === before.dob);
      if (arrived) {
        // That person was added. If the form still holds them, this press is done. If the form now holds someone else
        // (or a corrected name), the list is brought up to date so the first person shows, and what is typed now is
        // sent: saying "added" for someone who was never sent would be untrue (Critic, PR 1409).
        if (before.name === name.trim() && before.dob === dob) return added(arrived);
        unanswered.current = null; keep(arrived);
        await refresh().catch(() => {});
      }
    }
    const response = await send(forHousehold("/api/family", shown), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ displayName: name, relationship, dateOfBirth: dob, preferredName: preferred.trim(), ...(sexField ? { sex } : {}) }) });
    const payload = await response.json().catch(() => ({}));
    unanswered.current = payload.noConnection === true ? { name: name.trim(), dob, ids: family.map((m) => m.id) } : null;
    if (!response.ok) return setStatus(customerMessage(payload.error, "This family member couldn't be added. Try again in a moment."));
    await added(payload.member);
  }

  async function save(member: Member) {
    await once(`save-${member.id}`, () => saveOnce(member));
  }

  async function saveOnce(member: Member) {
    const empty = editEmpty(member).find(([, isEmpty]) => isEmpty);
    if (empty) {
      // An earlier "Saved …" or error line for this person would sit beside the Required marks: it no longer applies.
      if (statusFor === member.id) { setStatus(""); setStatusFor(null); setStatusIsError(false); }
      setEditTried((t) => ({ ...t, [member.id]: true })); focusAfterRender(`fm-${member.id}-${empty[0]}`); return;
    }
    const wrongDate = !member.date_of_birth ? "" : member.date_of_birth > todayIso() ? "A date of birth can't be in the future." : member.date_of_birth < "1900-01-01" ? "Check the year of that date of birth." : "";
    if (wrongDate) { setStatusFor(member.id); setStatusIsError(true); return setStatus(wrongDate); }
    const response = await send(forHousehold(`/api/family/${member.id}`, household.current), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ displayName: member.display_name, relationship: member.relationship, dateOfBirth: member.date_of_birth, preferredName: member.preferred_name, notes: member.notes, ...(sexField ? { sex: member.sex ?? null } : {}) }) });
    const payload = await response.json().catch(() => ({}));
    setStatusFor(member.id);
    setStatusIsError(!response.ok);
    if (payload.error === NOT_FOUND) return gone(member);
    if (response.ok) { keep(member); setEditing(null); setEditTried((t) => ({ ...t, [member.id]: false })); }
    setStatus(response.ok ? `Saved ${member.display_name}.` : (customerMessage(payload.error, "Your changes couldn't be saved. Try again in a moment.")));
    if (response.ok) await refresh().catch(() => {});
  }

  // A freshly-added or untouched profile has nothing to save -- showing an
  // always-on Save button next to it reads as "did this actually save?"
  // Comparing against the last-fetched/last-saved snapshot lets the button
  // disable itself (and say so) until there is a real edit to persist.
  function isDirty(member: Member) {
    const original = baseline[member.id];
    if (!original) return false;
    return EDITED.some((f) => (original[f] ?? null) !== (member[f] ?? null));
  }

  async function remove(member: Member) {
    // A native confirm() blocks the whole tab's event loop until dismissed --
    // an inline arm-then-confirm click avoids that (and the jarring OS-styled
    // popup) while still requiring a deliberate second click before anything
    // irreversible happens.
    if (confirmId !== member.id) { setConfirmId(member.id); return; }
    // The line about the last person would otherwise show on this one while the request is under way.
    setConfirmId(null); setStatus(""); setStatusIsError(false); setStatusFor(member.id);
    const response = await send(forHousehold(`/api/family/${member.id}`, household.current), { method: "DELETE" });
    const payload = await response.json().catch(() => ({}));
    setStatusIsError(!response.ok);
    if (payload.error === NOT_FOUND) return gone(member);
    if (response.ok) drop(member.id);
    setStatus(response.ok ? `Removed ${baseline[member.id]?.display_name ?? member.display_name}.` : (customerMessage(payload.error, "This family member couldn't be removed. Try again in a moment.")));
    if (response.ok) await refresh().catch(() => {});
  }

  /** The server has no such person: they were removed already, in another tab or by a press whose answer was lost. */
  async function gone(member: Member) {
    drop(member.id); setStatusFor(member.id); setStatusIsError(true);
    setStatus(`${baseline[member.id]?.display_name ?? member.display_name} is no longer in your family list.`);
    await refresh().catch(() => {});
  }

  /** Which add-form fields are empty, by field id, in screen order. */
  const newEmpty: [string, boolean][] = [["name", !name.trim()], ["relationship", !relationship], ["dob", !dob], ["sex", sexField && !sex], ["preferred", !preferred.trim()]];
  const newShows = (field: string) => newTried && newEmpty.some(([f, isEmpty]) => f === field && isEmpty);
  /** Which of a person's details are empty, by field id: the full name, and the details profileGaps asks for. */
  function editEmpty(member: Member): [string, boolean][] {
    const gaps = profileGaps(member, sexField).map((g) => PROFILE_GAP_FIELD[g]);
    return [["name", !member.display_name.trim()], ...["relationship", "dob", "sex", "preferred"].map((f): [string, boolean] => [f, gaps.includes(f)])];
  }
  const editShows = (member: Member, field: string) => !!editTried[member.id] && editEmpty(member).some(([f, isEmpty]) => f === field && isEmpty);

  function update(id: string, patch: Partial<Member>) { setFamily((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item)); }

  return (
    <div className="page people-page">
      <header className="page-header compact"><div><h1><span className="title-icon"><Icon name="family"/></span>Account settings</h1></div></header>
      {left && <div className="upload-status" role="status" data-testid="left-household" style={{ marginBottom: "var(--sp-3)" }}>You left the household.</div>}
      <AccountTabs />
      {/* How to add someone is said only to the one who can (TE2 round 88 #2). */}
      <div className="section-heading"><div><h2>Your family</h2><p data-testid="family-intro">People your policies cover.</p></div></div>

      <section className="section">
        {/* On a slow connection the list takes a few seconds: a household with people on file saw none, and nothing
            said why (slow-connection walk, 25 Dec). */}
        {!loaded && !loadFailed && <div className="empty-card" role="status" data-testid="family-loading">Loading your family…</div>}
        {!loaded && loadFailed && <div className="alert error" role="alert" data-testid="family-load-failed"><strong>Your family couldn&rsquo;t be loaded.</strong><span> Refresh the page in a moment.</span></div>}
        {/* About someone whose card has gone: said where the cards are. Under the Add form it was off a phone's screen. */}
        {status && offList && <div ref={offListLine} className={`upload-status${statusIsError ? " error" : ""}`} role={statusIsError ? "alert" : "status"} style={{ marginBottom: "var(--sp-3)" }} data-testid="family-list-status">{status}</div>}
        {canManage === false && loaded && listKnown && !family.length && <div className="empty-card" data-testid="family-none-yet">No one has been added yet. The people the household owner adds will show here.</div>}
        <div className="profile-list">
          {family.map((member, i) => (
            <div className="profile-card" key={member.id} data-testid="profile-card" data-person={i % 4}>
              {/* Kept simple (DC, 18 Nov): who they are. Their name opens their cover; documents and kinds of cover live there. */}
              <div className="profile-summary">
                <div className="avatar profile-avatar">{(baseline[member.id]?.display_name ?? member.display_name).slice(0,1).toUpperCase()}</div>
                <div><strong><a className="profile-name" href={`/ledger?member=${member.id}`} data-testid="family-see-cover" aria-label={`See cover for ${baseline[member.id]?.display_name ?? member.display_name}`}>{baseline[member.id]?.display_name ?? member.display_name}<span className="profile-name-go" aria-hidden="true">See cover →</span></a></strong><small>{[relationshipLabel(baseline[member.id]?.relationship ?? member.relationship, !canManage),
                  ageWords(baseline[member.id]?.date_of_birth ?? null, today),
                  baseline[member.id]?.sex === "unspecified" ? null : sexLabel(baseline[member.id]?.sex),
                  baseline[member.id]?.preferred_name ? `goes by ${baseline[member.id]?.preferred_name}` : null].filter(Boolean).join(" · ")}</small></div>
              </div>
              <div className="profile-glance">
                {/* Details still missing (people added before they were asked for): one plain line and a way to add them. */}
                {(() => { const gaps = profileGaps(baseline[member.id] ?? member, sexField); if (!gaps.length || editing === member.id || !canManage) return null;
                  const who = baseline[member.id]?.display_name ?? member.display_name;
                  return <p className="profile-missing" data-testid="profile-missing">Add {who}&rsquo;s {listWords(gaps)}. <button type="button" className="text-link" onClick={() => { setEditing(member.id); setTimeout(() => document.getElementById(`fm-${member.id}-${PROFILE_GAP_FIELD[gaps[0]]}`)?.focus(), 0); }}>Add now</button></p>; })()}
              </div>
              <div className="profile-fields" id={`fm-${member.id}-details`} hidden={editing !== member.id && !isDirty(member)}>
                <div className="field"><label htmlFor={`fm-${member.id}-name`}>Full name <Req /></label><input id={`fm-${member.id}-name`} required value={member.display_name} onChange={(e) => update(member.id,{ display_name:e.target.value })} {...invalid(`fm-${member.id}-name`, editShows(member, "name"))} /><Missing id={`fm-${member.id}-name`} show={editShows(member, "name")} /></div>
                <div className="field"><label htmlFor={`fm-${member.id}-relationship`}>Relationship <Req /></label><select id={`fm-${member.id}-relationship`} required value={member.relationship ?? ""} onChange={(e) => update(member.id,{ relationship:e.target.value })} {...invalid(`fm-${member.id}-relationship`, editShows(member, "relationship"))}><option value="" disabled>Choose…</option>{RELATIONSHIPS.map((r) => <option key={r} value={r}>{relationshipLabel(r)}</option>)}</select><Missing id={`fm-${member.id}-relationship`} show={editShows(member, "relationship")} /></div>
                <div className="field"><label htmlFor={`fm-${member.id}-dob`}>Date of birth <Req /></label><input id={`fm-${member.id}-dob`} required type="date" min="1900-01-01" max={today} value={member.date_of_birth ?? ""} onChange={(e) => update(member.id,{ date_of_birth:e.target.value || null })} {...invalid(`fm-${member.id}-dob`, editShows(member, "dob"))} aria-describedby={editShows(member, "dob") ? `fm-${member.id}-dob-error fm-${member.id}-dob-note` : `fm-${member.id}-dob-note`} /><small id={`fm-${member.id}-dob-note`} className="field-note">Used to work out which age limits apply.</small><Missing id={`fm-${member.id}-dob`} show={editShows(member, "dob")} /></div>
                {sexField ? <div className="field"><label htmlFor={`fm-${member.id}-sex`}>Sex <Req /></label><select id={`fm-${member.id}-sex`} required value={member.sex ?? ""} onChange={(e) => update(member.id,{ sex:e.target.value || null })} {...invalid(`fm-${member.id}-sex`, editShows(member, "sex"))} aria-describedby={editShows(member, "sex") ? `fm-${member.id}-sex-error fm-${member.id}-sex-note` : `fm-${member.id}-sex-note`}><option value="" disabled>Choose…</option>{SEXES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><small id={`fm-${member.id}-sex-note`} className="field-note">Helps DearPolicy read &ldquo;she&rdquo; or &ldquo;he&rdquo; in your questions. &ldquo;Prefer not to say&rdquo; is fine.</small><Missing id={`fm-${member.id}-sex`} show={editShows(member, "sex")} /></div> : null}
                <div className="field"><label htmlFor={`fm-${member.id}-preferred`}>Preferred name <Req /></label><input id={`fm-${member.id}-preferred`} required placeholder="What you call them" value={member.preferred_name ?? ""} onChange={(e) => update(member.id,{ preferred_name:e.target.value || null })} {...invalid(`fm-${member.id}-preferred`, editShows(member, "preferred"))} aria-describedby={editShows(member, "preferred") ? `fm-${member.id}-preferred-error fm-${member.id}-preferred-note` : `fm-${member.id}-preferred-note`} /><small id={`fm-${member.id}-preferred-note`} className="field-note">If they have no other name, use their full name again.</small><Missing id={`fm-${member.id}-preferred`} show={editShows(member, "preferred")} /></div>
              </div>
              {/* Removing someone says what happens before it is confirmed: a person still on a document can't be
                  removed (untick them there first; answers that used their cover are then marked out of date). */}
              {confirmId === member.id && <div className="profile-remove-warning" role="alert">{member.policy_count
                ? (() => { const w = removeLinkedWarning(baseline[member.id]?.display_name ?? member.display_name, member.policy_count, member.documents ?? []); return <><strong>{w.lead}</strong> {w.step}</>; })()
                : <><strong>Remove {baseline[member.id]?.display_name ?? member.display_name} from your household?</strong> This can&rsquo;t be undone. Saved answers that used their cover are marked out of date when reopened. If DearPolicy still has chats or claims about them, it keeps them and says so.</>}</div>}
              {statusFor === member.id && status && confirmId !== member.id ? <p className={`profile-status${statusIsError ? " error" : ""}`} role={statusIsError ? "alert" : "status"}>{status}</p> : null}
              {canManage && <div className="profile-actions">
                {editing === member.id || isDirty(member) ? <>
                  <button className="button secondary" disabled={!isDirty(member)} aria-busy={sending.has(`save-${member.id}`) || undefined} onClick={() => save(member)}>{sending.has(`save-${member.id}`) ? "Saving\u2026" : isDirty(member) ? "Save" : "Saved"}</button>
                  <button className="button secondary" onClick={() => { update(member.id, baseline[member.id]); setEditing(null); setEditTried((t) => ({ ...t, [member.id]: false })); }}>{isDirty(member) ? "Undo changes" : "Close"}</button>
                </> : <button className="button secondary" aria-expanded={false} aria-controls={`fm-${member.id}-details`} onClick={() => setEditing(member.id)}>Edit details</button>}
                {/* Someone still on a document can't be removed, so they are sent where the next step is, not offered a delete that fails. */}
                {confirmId === member.id && member.policy_count
                  ? (() => { const w = removeLinkedWarning(baseline[member.id]?.display_name ?? member.display_name, member.policy_count, member.documents ?? []); return <Link className="button primary" href={w.href} data-testid="remove-linked-open">{w.action}</Link>; })()
                  : <button className={`button secondary${confirmId === member.id ? " danger" : ""}`} onClick={() => remove(member)} aria-label={confirmId === member.id ? `Confirm delete ${member.display_name}` : `Delete ${member.display_name}`}>{confirmId === member.id ? "Confirm delete" : "Delete"}</button>}
                {confirmId === member.id && <button className="button secondary" onClick={() => setConfirmId(null)}>Cancel</button>}
              </div>}
            </div>
          ))}
        </div>
      </section>

      {/* The people come first: a returning household opens this page to see or change them, and adds someone rarely. */}
      {!canManage ? <OwnerOnlyNote>Only the household owner can add, change or remove family members.</OwnerOnlyNote> :
      <section id="add-family" className="profile-add-panel" aria-label="Add a family member">
        {/* The first person's next step comes before the form for the next person, in reading order, with its own "added"
            line; a later save, removal or failed add replaces that line and hides the step (new-household score round 11). */}
        {showNextStep && <div className="upload-status" role="status">{status}</div>}
        {showNextStep && <p ref={nextStep} className="family-next-step" data-testid="family-next-step">Next, upload a schedule, certificate or renewal notice. <Link href="/policies" className="button primary">Upload a document</Link></p>}
        {family.length ? <button type="button" className="button secondary profile-add-toggle" aria-expanded={addOpen} aria-controls="add-family-form" onClick={()=>setAddOpen(v=>!v)}>{!addOpen&&<Icon name="plus"/>}{addOpen?"Close":"Add a family member"}</button> : loaded && listKnown ? <p className="field-note" data-testid="family-start-note">Start with yourself. Add other family members anytime.</p> : null}
        <form id="add-family-form" hidden={family.length>0&&!addOpen} onSubmit={add} noValidate className="profile-add-grid" onChange={() => { if (status) { setStatus(""); setStatusFor(null); } }}>
          <div className="field wide"><label htmlFor="fm-new-name">Full name, as on their policies <Req /></label><input id="fm-new-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="For example, Alex Chen" autoComplete="off" required {...invalid("fm-new-name", newShows("name"))} /><Missing id="fm-new-name" show={newShows("name")} /></div>
          <div className="field"><label htmlFor="fm-new-relationship">Relationship to you <Req /></label><select id="fm-new-relationship" value={relationship} onChange={(e) => setRelationship(e.target.value)} required {...invalid("fm-new-relationship", newShows("relationship"))}><option value="" disabled>Choose…</option>{RELATIONSHIPS.map((r) => <option key={r} value={r}>{relationshipLabel(r)}</option>)}</select><Missing id="fm-new-relationship" show={newShows("relationship")} /></div>
          <div className="field"><label htmlFor="fm-new-dob">Date of birth <Req /></label><input id="fm-new-dob" type="date" min="1900-01-01" max={today} value={dob} onChange={(e) => setDob(e.target.value)} required {...invalid("fm-new-dob", newShows("dob"))} aria-describedby={newShows("dob") ? "fm-new-dob-error fm-new-dob-note" : "fm-new-dob-note"} /><small id="fm-new-dob-note" className="field-note">Used to work out which age limits apply.</small><Missing id="fm-new-dob" show={newShows("dob")} /></div>
          {sexField ? <div className="field"><label htmlFor="fm-new-sex">Sex <Req /></label><select id="fm-new-sex" value={sex} onChange={(e) => setSex(e.target.value)} required {...invalid("fm-new-sex", newShows("sex"))} aria-describedby={newShows("sex") ? "fm-new-sex-error fm-new-sex-note" : "fm-new-sex-note"}><option value="" disabled>Choose…</option>{SEXES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><small id="fm-new-sex-note" className="field-note">Helps DearPolicy read &ldquo;she&rdquo; or &ldquo;he&rdquo; in your questions. &ldquo;Prefer not to say&rdquo; is fine.</small><Missing id="fm-new-sex" show={newShows("sex")} /></div> : null}
          <div className="field"><label htmlFor="fm-new-preferred">Preferred name <Req /></label><input id="fm-new-preferred" value={preferred} onChange={(e) => setPreferred(e.target.value)} placeholder="For example, Alex" autoComplete="off" required {...invalid("fm-new-preferred", newShows("preferred"))} aria-describedby={newShows("preferred") ? "fm-new-preferred-error fm-new-preferred-note" : "fm-new-preferred-note"} /><small id="fm-new-preferred-note" className="field-note">If they have no other name, use their full name again.</small><Missing id="fm-new-preferred" show={newShows("preferred")} /></div>
          {/* Never disabled once loaded: pressing Add with a field empty marks each empty field "Required". */}
          <button className="button primary" type="submit" disabled={!loaded} aria-describedby={!loaded && loadFailed ? "fm-new-off" : undefined} aria-busy={sending.has("add") || undefined}>{sending.has("add") ? "Adding\u2026" : "+ Add person"}</button>
          {!loaded && loadFailed && <p className="field-note" id="fm-new-off" data-testid="family-add-off">You can add someone once your family has loaded. Refresh the page in a moment.</p>}
        </form>
        {status && !statusFor && !showNextStep && <div className={`upload-status${statusIsError ? " error" : ""}`} role={statusIsError ? "alert" : "status"}>{status}</div>}
      </section>}

      <HouseholdAccess />
    </div>
  );
}

