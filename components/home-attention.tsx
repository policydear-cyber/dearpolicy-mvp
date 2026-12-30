"use client";
import { stillUnsure } from "@/lib/policies/unsure-name";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { NOT_FAMILY_KEY } from "@/components/device-memory";
import { Icon } from "@/components/icons";
import { useCanManageHousehold } from "@/components/household-role";
import { useGuidedEntryMode } from "@/components/guided-entry-mode";
import { documentCardTitle } from "@/lib/policies/document-name";
import { waitsForPassword } from "@/lib/documents/upload-problems";
import { INCOMPLETE_PDF_MESSAGE } from "@/lib/documents/processing-errors";
import { failedDocumentAdvice } from "@/lib/documents/failure-advice";
import { askExamples, kindsStillAsked, askWhose } from "@/lib/home/ask-examples";
import { documentTodoHere, householdTodosHere } from "@/lib/home/unclaimed-here";
import { uploadedForName } from "@/lib/policies/uploaded-for";


type Policy = {
  id: string; product_name: string | null; original_filename: string | null; insurer?: string | null; document_role?: string | null; policy_number?: string | null; processing_status: string; processing_error?: string | null; created_at?: string | null;
  personal_coverage_confirmed: boolean; detected_people: { name: string; matchedFamilyMemberId: string | null }[];
  upload_choice?: string | null; linked_people?: { id: string }[]; page_count?: number | null; needs_review?: boolean; review_reason?: string | null;
};
type Claim = { id: string; family_member_id: string; conversation_id?: string | null; event_summary: string | null; updated_at: string;
  display?: { label: string; tone: "info" | "waiting" | "ready"; requestedDocuments: string[] } | null };
type Item = { key: string; tone: "warn" | "info"; title: string; detail: string; href: string | null; action: string };

/** A document's title as its Documents card shows it: never its file name (DC 18 Nov: no file names). */
const docName = (p: Policy) => documentCardTitle(p);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function readJson<T>(key: string, fallback: T): T { try { return JSON.parse(localStorage.getItem(key) || "") as T; } catch { return fallback; } }

/** Home's ask box: Ask DearPolicy is the main feature, so it sits beside the person's cards, never only in the menu (DC
 * 16 Nov). It opens the chat with the question and the person chosen on Home. */
type HomeAskProps = { memberId?: string; name?: string | null; viewerIsPerson?: boolean; kinds?: string[]; noDocuments?: boolean; under18?: boolean; saidDied?: boolean };
export function HomeAsk(props: HomeAskProps) {
  const mode = useGuidedEntryMode();
  if (mode === "legacy") return <LegacyHomeAsk {...props}/>;
  const canCheck = mode === "guided";
  return <section className="home-ask-panel" id="ask" data-testid="home-ask" aria-labelledby="home-ask-title">
    <h2 id="home-ask-title"><span className="title-icon"><Icon name="ask"/></span>{mode === "guided" ? "Check a policy" : "Policy checks"}</h2>
    <p>{mode === "unavailable" ? "Guided policy checks aren’t available right now." : "Choose a person and a listed policy topic to check what their papers say."}</p>
    {mode === "guided" && <p className="muted">Open-ended chat and claim estimates aren’t available in this beta.</p>}
    {canCheck ? <Link className="button primary" data-testid="home-guided-link" href={props.memberId ? "/chat?member=" + encodeURIComponent(props.memberId) : "/chat"}>Check a policy fact</Link> : <Link className="button secondary" href="/policies">Open Documents</Link>}
  </section>;
}

function LegacyHomeAsk({ memberId, name, viewerIsPerson = false, kinds: held = [], noDocuments = false, under18 = false, saidDied = false }: HomeAskProps) {
  const router = useRouter();
  const kinds = kindsStillAsked(held, saidDied);
  const [question, setQuestion] = useState("");
  function go(text: string) {
    const params = new URLSearchParams();
    if (text.trim()) params.set("ask", text.trim().slice(0, 2000));
    if (memberId) params.set("member", memberId);
    const query = params.toString();
    router.push(`/chat${query ? `?${query}` : ""}`);
  }
  function ask(e: FormEvent) { e.preventDefault(); go(question); }
  // Worded for the person shown: "I" only when that person is the one asking (lib/home/ask-examples.ts, round 20).
  // A person with no document on file gets no examples: any would ask about cover nothing shows they hold (TE2 round 49 #6:
  // "What should Ada do after a car accident?" for an 8-year-old with nothing on file).
  const examples = noDocuments ? [] : askExamples(name, viewerIsPerson, kinds, under18);
  return <section className="home-ask-panel" id="ask" data-testid="home-ask" aria-labelledby="home-ask-title">
    <h2 id="home-ask-title"><span className="title-icon"><Icon name="ask" /></span>Ask DearPolicy</h2>
    <p>Questions about {askWhose(name, viewerIsPerson)} cover or claims</p>
    <form className="home-ask" onSubmit={ask} role="search" aria-label="Ask DearPolicy">
      <label htmlFor="home-ask-input" className="sr-only">Your question</label>
      <textarea id="home-ask-input" value={question} maxLength={2000} rows={2} onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(question); } }}
        placeholder="What would you like to know?" enterKeyHint="send" />
      <button className="button primary" type="submit"><Icon name="ask" />Ask</button>
    </form>
    {examples.length > 0 && <ul className="home-ask-examples" aria-label="Example questions">{examples.map((q) => <li key={q}><button type="button" onClick={() => go(q)}>{q}</button></li>)}</ul>}
  </section>;
}

/** What needs the household on Home, under the cards: a document that couldn't be read, a name to confirm, a claim waiting
 * on them. Nothing when nothing needs them (DC 16 Nov: Home only shows what matters). Built only from GET /api/policies and
 * GET /api/claims, the same data the Documents and Claims pages show. */
export function HomeAttention({ memberId, family = [], askedAbove = [] }: { memberId?: string; family?: { id: string; policy_count: number; display_name?: string }[]; askedAbove?: string[] } = {}) {
  const canManage = useCanManageHousehold();
  const mode = useGuidedEntryMode();
  const [policies, setPolicies] = useState<Policy[] | null>(null);
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [notFamily, setNotFamily] = useState<string[]>([]);

  useEffect(() => {
    setNotFamily(readJson<string[]>(NOT_FAMILY_KEY, []));
    fetch("/api/policies", { cache: "no-store" }).then((r) => r.json()).then((d) => setPolicies(d.policies ?? [])).catch(() => setPolicies([]));
    if (mode === "legacy") fetch("/api/claims", { cache: "no-store" }).then((r) => r.json()).then((d) => setClaims(d.claims ?? [])).catch(() => setClaims([]));
    else setClaims([]);
  }, [mode]);

  const items: Item[] = [];
  // The household's own to-dos once, on the Home it opens on; a claim's also on its person's Home.
  const here = householdTodosHere(family, memberId);
  // A document's own to-do is also listed on its person's Home (the one it was uploaded for or is linked to).
  const all = (policies ?? []).filter((p) => here || documentTodoHere(p, memberId));
  // A locked PDF only waits for its password: that is its step, never "try again or upload a clearer copy" (TE2 round 31 #2).
  const locked = all.filter((p) => waitsForPassword(p));
  const failed = all.filter((p) => p.processing_status === "failed" && !waitsForPassword(p));
  // A nameless locked PDF shown on another person's Home (the one the household opens on) says whom it was uploaded for, as
  // chosen at upload, so it is not read as this person's (TE2 round 90 #4). Never a guess: only the upload's own choice.
  const lockedFor = locked.length === 1 ? uploadedForName(locked[0], family) : null;
  // The same for a nameless document that couldn't be read: whose upload it was, so one person's Home doesn't say "your
  // documents" for a scan uploaded for someone else (TE2 round 128 #4).
  const failedFor = failed.length === 1 ? uploadedForName(failed[0], family) : null;
  // A member can do nothing on Documents for these: the line stays, the link does not (TE2 round 60 #5).
  if (locked.length) items.push({ key: "locked", tone: "warn", href: !canManage ? null : locked.length === 1 ? `/policies#doc-${locked[0].id}` : "/policies", action: "Open",
    title: locked.length === 1 ? (!locked[0].product_name?.trim() && !locked[0].insurer?.trim() ? `One PDF${lockedFor ? ` uploaded for ${lockedFor}` : ""} needs its password` : `“${docName(locked[0])}” needs its password`) : `${locked.length} PDFs need their passwords`,
    detail: `Answers can’t use ${locked.length === 1 ? "it" : "them"} until ${canManage ? "you enter" : "the household owner enters"} ${locked.length === 1 ? "it" : "them"} on Documents.` });
  if (failed.length) items.push({ key: "failed", tone: "warn", href: !canManage ? null : failed.length === 1 ? `/policies#doc-${failed[0].id}` : "/policies", action: "Open",
    title: failed.length === 1 ? (!failed[0].product_name?.trim() && !failed[0].insurer?.trim() ? (failedFor ? `One document uploaded for ${failedFor} couldn’t be read` : `One of ${canManage ? "your" : "the household’s"} documents couldn’t be read`) : `“${docName(failed[0])}” couldn’t be read`) : `${failed.length} of ${canManage ? "your" : "the household’s"} documents couldn’t be read`,
    // A cut-off download is fixed by downloading it again, never by a clearer copy (TE2 round 61 #6).
    detail: failed.every((p) => p.processing_error === INCOMPLETE_PDF_MESSAGE)
      ? `Answers can’t use ${failed.length === 1 ? "it" : "them"} until ${failed.length === 1 ? "it is" : "they are"} read. ${canManage ? "You can" : "The household owner can"} download ${failed.length === 1 ? "it" : "them"} again from the insurer and upload the new ${failed.length === 1 ? "copy" : "copies"}.`
      // A damaged file or an unreadable photo: Documents offers no Read again for it, so Home never says "try again" either
      // (TE2 round 119 #1). The same advice Documents shows decides it.
      : failed.every((p) => failedDocumentAdvice(p.processing_error, { hasPages: !!p.page_count }).nextStep === "upload_another")
      ? `Answers can’t use ${failed.length === 1 ? "it" : "them"} until ${failed.length === 1 ? "it is" : "they are"} read. Reading ${failed.length === 1 ? "it" : "them"} again won’t help: ${canManage ? "you can" : "the household owner can"} upload another copy.`
      : failed.length === 1
      ? `Answers can’t use it until it is read. ${canManage ? "You can" : "The household owner can"} try again or upload a clearer copy.`
      : `Answers can’t use them until they are read. ${canManage ? "You can" : "The household owner can"} try again or upload clearer copies.` });
  // A document whose one printed name "Whose document is this?" already asks about, above, is not asked about twice (TE2 round 177 #2).
  const names = (here ? all : []).filter((p) => !askedAbove.includes(p.id) && p.personal_coverage_confirmed && p.processing_status === "ready")
    .flatMap((p) => p.detected_people.filter((n) => !n.matchedFamilyMemberId && !notFamily.includes(`${p.id}:${n.name}`)).map((n) => ({ policy: p, name: n.name })));
  // Saying who a printed name is belongs to the household owner (components/household-role): not a member's to-do.
  if (names.length && canManage) items.push({ key: "names", tone: "info", href: `/policies#doc-${names[0].policy.id}`, action: "Confirm",
    title: names.length === 1 ? `Who is “${names[0].name}”?` : `${names.length} names to confirm`,
    detail: names.length === 1 ? `Named in ${docName(names[0].policy)}. DearPolicy won’t use this document for that person until you say who they are.` : "Named in your documents. DearPolicy won’t use those documents for these people until you say who they are." });
  // A policy that prints somebody not in Family, kept with the person it was uploaded for: its cover and premium count as
  // theirs until someone says who it is (TE2 round 187 #1, a friend's policy "Covered" with no doubt said).
  const unsure = all.filter((p) => p.personal_coverage_confirmed && p.processing_status === "ready" && p.needs_review)
    .flatMap((p) => stillUnsure(p, family).map((u) => ({ policy: p, ...u })))
    // On that person's Home and the opening one, not on everybody's.
    .filter((u) => here || u.memberId === memberId);
  for (const u of unsure) items.push({ key: `unsure-${u.policy.id}-${u.name}`, tone: "warn", href: canManage ? `/policies#doc-${u.policy.id}` : null, action: "Check",
    title: `“${docName(u.policy)}” is in the name of ${u.name}`,
    detail: `${u.inFamily ? "" : "Nobody in your family has that name. "}It counts as ${u.kept}’s because it was uploaded for ${u.kept}. ${canManage ? "Check who it is for." : "The household owner can say who it is for."}` });
  for (const c of mode === "legacy" ? claims ?? [] : []) {
    if (!here && c.family_member_id !== memberId) continue;
    const tone = c.display?.tone;
    if (tone === "waiting" && c.display?.requestedDocuments.length) items.push({ key: `c-${c.id}`, tone: "info", href: `/claims/${c.id}`, action: "Send",
      title: `${plural(c.display.requestedDocuments.length, "document", "documents")} to send`, detail: c.event_summary ?? "For a claim" });
    else if (tone === "info") items.push({ key: `c-${c.id}`, tone: "info", href: c.conversation_id ? `/chat?conversation=${c.conversation_id}` : `/chat?member=${c.family_member_id}`, action: "Continue",
      title: "Questions to answer", detail: c.event_summary ?? "For a claim" });
  }
  const loaded = policies !== null && (mode !== "legacy" || claims !== null);

  if (!loaded || !items.length) return null;
  // A member can't enter a password or read a document again: when every item is the owner's to do, the heading says so
  // instead of asking for the member's attention (TE2 round 36 #11).
  const heading = !canManage && items.every((i) => i.key === "locked" || i.key === "failed") ? "Waiting on the household owner" : "Needs your attention";
  return <section className="section home-attention" data-testid="home-attention" aria-label={heading}>
    <h2 className="home-attention-title">{heading} <span>{items.length}</span></h2>
    <ul className="home-attention-list">{items.slice(0, 5).map((i) => <li key={i.key} className={i.tone}>
      {i.href ? <Link href={i.href}><span className="home-attention-text"><strong>{i.title}</strong><small>{i.detail}</small></span><span className="home-attention-action">{i.action} ›</span></Link>
        : <div className="home-attention-row"><span className="home-attention-text"><strong>{i.title}</strong><small>{i.detail}</small></span></div>}
    </li>)}</ul>
    {items.length > 5 ? <p className="muted">{plural(items.length - 5, "more item is", "more items are")} {mode === "legacy" ? "on the Documents and Claims pages." : "on Documents."}</p> : null}
  </section>;
}

