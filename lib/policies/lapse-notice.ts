/**
 * A notice from the insurer that a policy lapsed ("Notice of Lapse": "Your policy lapsed on 15 August 2026 … You may
 * apply to reinstate it within 3 years"). Reading files it as a notice ("other", lib/documents/messy.ts
 * statusNoticeRole), never as cover, so until now its lapse appeared nowhere and Home invited "ask what it covers"
 * (TE2 round 61 #2). The lapse is the one printedPolicyLapse finds (the policy itself lapsed on a printed date, no later
 * reinstatement, no "remains in force"); the notice proves only what it prints, never cover or an amount.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { printedPolicyLapse } from "@/lib/policies/printed-lapse";
import { printedDay } from "@/lib/benefit-table/dates";
import { normalizedIdentifier } from "@/lib/policies/document-name";

/** "You may apply to reinstate it", "can be reinstated", "apply for reinstatement", "Reinstatement may be possible within 2
 * years", a sentence opening "To reinstate, …" (TE2 round 135 #1): the notice says a way back exists. Never "Reinstatement
 * is not available". */
const MAY_REINSTATE = /\b(?:may|can|could)\s+(?:still\s+)?(?:(?:apply|ask)\s+(?:to|for)\s+)?(?:reinstate\w*|revive|revival)\b|\b(?:may|can|could)\s+(?:still\s+)?be\s+(?:reinstated|revived)\b|\bapply\s+(?:to\s+reinstate|for\s+(?:its\s+|the\s+)?reinstatement)\b|\breinstatement\s+(?:may\s+(?:still\s+)?be|is|will\s+be)\s+(?:possible|available)\b|(?:^|[.!?]\s+)to\s+reinstate\b/i;

/** A word that turns a reinstatement sentence into a refusal. */
const REFUSAL = /\b(?:no|not|cannot|can['’]t|unable|never|longer)\b/i;
/** An opening clause before the main one ("If you have not paid yet, you may still reinstate…"): its own "not" does not
 * refuse the reinstatement said after its comma (TE2 on #1327). Only a sentence that opens with one of these words. */
const OPENING_CLAUSE = /^(?:if|when|once|unless|although|though|while|since|as|because|after|given\s+that|even\s+(?:if|though))\b[^,;:]*[,;:]\s*/i;

/** A printed date: "15 August 2026", "15 Aug 2026", "August 15, 2026", "15/08/2026". */
const DATE = String.raw`(\d{1,2}\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})`;
/** The policy itself ended by the insurer's act or the holder's surrender, as a fact on a date: "your policy was
 * terminated on 15 August 2026", "this plan has been surrendered and cancelled with effect from 1 July 2026". Never a
 * future or conditional end ("will be terminated", "If the policy is terminated on…"), a rider's or benefit's end, or a
 * notice that also says the policy is in force or was reinstated (TE2 PR 1103 LOW: many insurers say "terminated"). */
const ENDED = new RegExp(String.raw`\b(?:this|the|your)\s+(policy|plan|contract|cover(?:age)?)\s+(?:has\s+been\s+|had\s+been\s+|was\s+)?(terminated|surrendered(?:\s+and\s+cancelled)?|cancelled|canceled)\s+(?:on|with\s+effect\s+from|effective(?:\s+from)?)\s+` + DATE, "i");
const CONDITIONAL = /\b(?:if|when|whenever|once|should|unless|in\s+the\s+event)\b/i;
const PART_OF_POLICY = /\b(?:riders?|benefits?|supplementary|add-?on)\b/i;
const STILL_IN_FORCE = /\b(?:remains?|continues?|stays?|is\s+still)\s+in\s+force\b/i;
const REINSTATED = /\b(?:was|has\s+been|is\s+now)\s+reinstated\b|\breinstated\s+with\s+effect\b/i;

/** What a notice prints about the policy itself ending, or null: a lapse (printedPolicyLapse), else a termination,
 * surrender or cancellation as above. Pure. */
export function lapseNoticeOf(pages: { page: number; text: string }[]): LapseNotice | null {
  const flat = pages.map((p) => p.text.replace(/\s+/g, " "));
  const mayReinstate = pages.some((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/).some((x) => {
    const sentence = x.replace(/\s+/g, " ").trim(), m = MAY_REINSTATE.exec(sentence);
    // A refusal earlier in the same sentence ("No further reinstatement is possible", "We cannot accept a request to
    // reinstate"): no way back is said. Fails closed (TE2 and Critic on #1327).
    if (!m) return false;
    const opening = OPENING_CLAUSE.exec(sentence);
    // Said inside the opening clause itself ("While reinstatement may be possible for some plans, this policy cannot…",
    // "If reinstatement is possible, we will write to you"): a condition or a contrast, never an offer (Critic on #1333).
    if (opening && m.index < opening[0].length) return false;
    const upTo = sentence.slice(opening ? opening[0].length : 0, m.index + m[0].length);
    return !REFUSAL.test(upTo);
  }));
  const lapse = printedPolicyLapse(pages);
  if (lapse?.printed) return { printed: lapse.printed, mayReinstate };
  if (flat.some((t) => STILL_IN_FORCE.test(t) || REINSTATED.test(t))) return null;
  // Lines are cut apart (a heading or a "Policy No.:" line is never part of the sentence), except a line wrapped
  // mid-sentence (the next line starts in lower case).
  const sentences = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/)).map((x) => x.replace(/\s+/g, " ").trim());
  const heading = (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3);
  for (const sentence of sentences) {
    const m = ENDED.exec(sentence);
    if (!m) continue;
    const before = sentence.slice(0, m.index);
    // The policy phrase is the sentence's subject: nothing before it but a lead-in ending in "that", a comma or a colon
    // ("We wish to inform you that…", "As requested,"). "Your GIRO arrangement for this policy was cancelled" or "Your
    // son's cover under this policy was terminated" is something else ending, not the policy (TE2 PR 1105 HIGH).
    const lead = before.trim();
    if (lead && !/(?:\bthat|[,:])$/i.test(lead)) continue;
    // A condition before or after it ("…terminated on 15 August 2026 unless you pay") is no fact; fail closed (Critic #1105 LOW).
    if (CONDITIONAL.test(before) || CONDITIONAL.test(sentence.slice(m.index + m[0].length)) || PART_OF_POLICY.test(before)) continue;
    // A bare "this cover" on a notice that names a rider or benefit anywhere may be that rider's end, not the policy's
    // ("Accident Rider notice / This cover was terminated on…": Critic #1105 MED); only policy, plan or contract stand.
    if (/^cover/i.test(m[1]) && flat.some((t) => PART_OF_POLICY.test(t))) continue;
    // A notice titled for a rider or benefit ("Accident Rider notice") is about that part, whatever its sentence calls it.
    if (heading.some((l) => PART_OF_POLICY.test(l))) continue;
    const word = m[2].toLowerCase();
    return { printed: m[3].replace(/\s+/g, " ").trim(), mayReinstate, kind: word.startsWith("surrender") ? "surrendered" : word.startsWith("terminat") ? "terminated" : "cancelled" };
  }
  return null;
}

/** "Your policy has been reinstated with effect from 15/10/2026", "the policy was reinstated on 15 October 2026": a fact,
 * never a condition ("Once your policy has been reinstated, …") or a future ("will be reinstated"). */
const REINSTATED_ON = new RegExp(String.raw`\b(?:was|has\s+been|had\s+been|is\s+now)\s+reinstated\b(?:\s+(?:with\s+effect\s+from|effective(?:\s+from)?|on|from)\s+` + DATE + ")?", "i");

/** Whether a paper prints the policy reinstated on or after `lapsed` (a printed date): a later letter undoes a lapse notice,
 * so Home never says a reinstated policy lapsed (TE2 round 139 #2). Only when both dates are read: an undated letter may be
 * from an earlier lapse, and hiding a real lapse is worse than showing a stale one (Critic on #1338). Pure. */
export function reinstatedSince(pages: { page: number; text: string }[], lapsed: string): boolean {
  const lapsedDay = printedDay(lapsed.replace(/\s+/g, " ").trim());
  return pages.some((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/).some((x) => {
    const sentence = x.replace(/\s+/g, " ").trim(), m = REINSTATED_ON.exec(sentence);
    if (!m || CONDITIONAL.test(sentence.slice(0, m.index))) return false;
    const day = m[1] ? printedDay(m[1].replace(/,/g, "").replace(/\s+/g, " ").trim()) : null;
    return day != null && lapsedDay != null && day >= lapsedDay;
  }));
}

/** The notice's own sentence saying the policy lapsed or ended on the date it prints, to quote on Home's policy row; null
 * when no one sentence of at most 240 characters holds both. Pure. */
export function lapseNoticeSentence(pages: { page: number; text: string }[], printed: string): string | null {
  const on = printed.replace(/\s+/g, " ").trim();
  const sentences = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/)).map((x) => x.replace(/\s+/g, " ").trim());
  return sentences.find((x) => x.length <= 240 && !x.endsWith("?") && x.includes(on) && /\b(?:lapsed|terminated|surrendered|cancell?ed)\b/i.test(x) && /\b(?:policy|plan|contract|cover(?:age)?|status)\b/i.test(x)) ?? null;
}

/** The notice itself says cover goes on after the lapse it prints: back in force, payment since received, converted to
 * paid-up or extended term cover, premiums resumed, reinstated (with or without a date), each stated as a fact in its own sentence. Such a notice still shows its
 * line on Home, but never ends the policy: the household still has cover, reduced or not (Critic on #1363). An offer
 * ("you may reinstate", "no longer in force", "we have not received your payment") is not that. Pure. */
const COVER_GOES_ON = [
  /\b(?:now|again|back|still)\s+in\s+force\b|\bin\s+force\s+(?:again|once\s+more)\b|\b(?:remains?|continues?|stays?|kept)\s+in\s+force\b/i,
  /(?<!\bno\s)(?<!\bwithout\s(?:a\s|any\s)?)\bpaid[\s-]*up\b|\bextended\s+term\b|\bconverted\b|\bcontinues\s+(?:as|in|to\s+(?:be|cover|protect|apply))\b|(?<!\bno\s(?:further\s|more\s)?)\b(?:cover(?:age)?|policy|plan|protection|insurance)\s+(?:of\s+\S+\s+)?(?:still\s+)?continues\b/i,
  /\b(?:cover(?:age)?|policy|plan)\s+(?:was\s+|were\s+|has\s+been\s+|have\s+been\s+)?resumed\b|\b(?:was|were|been|is\s+now|are\s+now|now)\s+(?:reinstated|restored|revived)\b/i,
  /\b(?:kept|keeps|remains?|stays?|is\s+still)\s+(?:your\s+|the\s+)?(?:policy\s+|cover(?:age)?\s+|plan\s+)?active\b/i,
];
/** Facts that keep the policy from being ended but are not the notice saying cover goes on: premiums resumed, a payment
 * received. Home says only what was printed (Critic on #1403). */
const PREMIUMS_RESUMED = /\b(?:premiums?|payments?)\s+(?:was\s+|were\s+|has\s+(?:been\s+)?|have\s+(?:been\s+)?)?resumed\b/i;
/** A rider's or add-on's own premiums resuming ("Rider premiums have resumed.", "Rider premium payments have resumed.":
 * TE2 on #1414) say nothing of the policy's, unless the policy is named with it in the sentence's subject ("Policy and
 * rider premiums have resumed": Critic on #1425, read through ownSubject as for cover going on). */
const PART_PREMIUMS_RESUMED = /\b(?:riders?|add-?ons?)['’]?s?\s+(?:premium\s+)?(?:premiums?|payments?)\s+(?:was\s+|were\s+|has\s+(?:been\s+)?|have\s+(?:been\s+)?)?resumed\b/i;
/** A clause about something else going on, which says nothing about this policy (TE2 on #1403), so the notice still
 * ends it: one rider, add-on or benefit as the clause's subject ("Your rider continues in force", "The Accident Benefit
 * Rider remains in force", "Your Hospital Cash benefit is still in force"), or another policy ("Cover under your other
 * policy HM-9900001 continues", "your premium for another policy"). Held to the strict side, because dropping a fact
 * hides cover (Critic on #1414):
 * - only one part, never "all benefits" or "riders and benefits": all of a policy's benefits is the policy;
 * - a plan named "… Benefit" ("Your LifeCare Benefit is back in force") may be the lapsed policy itself: kept;
 * - a sentence whose subject holds the policy itself ("Your policy and its riders remain in force", "This policy and your
 *   other policy remain in force") loses nothing (ownSubject). */
const ONE_PART_SUBJECT = /^\W*(?:(?:[Yy]our|[Tt]he|[Tt]his|[Ii]ts|[Hh]is|[Hh]er|[Tt]heir)\s+)?(?:[\w'’-]+\s+){0,3}(?:[Rr]ider|RIDER|[Aa]dd-?[Oo]n|benefit)\s+(?:still\s+|now\s+|also\s+)?(?:continues?|remains?|stays?|is|are|was|were|has|have)\b/;
const ANOTHER_POLICY = /\b(?:other|another|separate)\s+(?:policy|policies|plan|plans|contract)\b/i;
/** The policy itself is in the sentence's subject: a policy word of its own (never "other/another policy") anywhere before
 * the verb, whatever leads in ("Following your payment, policy HM-123 and its rider remain in force", "Cover under your
 * policy and your other policy remains in force"). */
const SUBJECT_VERB = /\b(?:continues?|remains?|stays?|is|are|was|were|has|have)\b/i;
const OWN_POLICY_WORD = /(?<!\b(?:other|another|separate)\s)\b(?:policy|plan|contract)\b|\b(?:this|the|your|our)\s+cover(?:age)?\b/i;
const ownSubject = (sentence: string) => { const verb = SUBJECT_VERB.exec(sentence); return OWN_POLICY_WORD.test(verb ? sentence.slice(0, verb.index) : sentence); };
const aboutSomethingElse = (clause: string) => ONE_PART_SUBJECT.test(clause) || ANOTHER_POLICY.test(clause);
const PAYMENT_RECEIVED = /(?<!\bnot\s)(?<!\bnot\syet\s)(?<!\bnever\s)\breceived\s+(?:your|the|a|full)\s+(?:outstanding\s+|overdue\s+)?(?:payment|premium)\b|\bsince\s+received\b|\b(?:payment|premium)\s+(?:has\s+(?:now\s+|since\s+)?been|was)\s+received\b/i;
/** A sentence that sets a condition states no fact anywhere in it ("If payment is received within 30 days, cover will be
 * restored", "Once the policy has been reinstated, cover continues"). */
const CONDITION = /\b(?:if|once|when|whenever|unless|provided|upon|after|as\s+soon\s+as|in\s+the\s+event|should\s+(?:you|the|your|we))\b|\?\s*$/i;
/** A clause that offers, asks, denies or looks ahead states no fact itself: "may be reinstated within 2 years", "To have
 * your policy reinstated", "has not been restored", "you must repay the loan" (TE2 on #1363, both directions: the offer
 * must still end the policy; "has since been reinstated and will continue" must not). Judged clause by clause. */
const NO_FACT_CLAUSE = /\b(?:may|might|can|cannot|could|would|will|shall|must|should|need(?:s|ed)?\s+to|ha(?:s|ve)\s+to|to\s+(?:have|keep|get|make|reinstate|restore|revive|resume|continue)|in\s+order\s+to|please|apply|application|subject\s+to|not|never|no\s+longer|declined|refused|rejected|unable)\b|\bcan['’]t\b|n['’]t\b/i;
const MORE_FACTS = /\b(?:remains?|is|are|stays?)\s+(?:still\s+|now\s+)?(?:in\s+place|active)\b|\bstill\s+covered\b|\bnow\s+provides\b|\breinstatement\b[^.]{0,40}\b(?:was|has\s+been|is)\s+(?:completed|approved|accepted)\b/i;
export function coverGoesOn(pages: { page: number; text: string }[]): boolean {
  return coverGoesOnSaid(pages) != null;
}
/** What the notice prints that keeps the policy from being ended: "cover" when it says cover itself goes on (in force,
 * reinstated, paid-up, continues), else "resumed" (premiums resumed) or "received" (a payment received): those two are
 * our reason not to end the policy, never the insurer's word on cover. Null when it prints none of them. Pure. */
export function coverGoesOnSaid(pages: { page: number; text: string }[]): "cover" | "resumed" | "received" | null {
  const sentences = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/)).map((x) => x.replace(/\s+/g, " ").trim());
  const partOnly = new Set<string>();
  const clauses = sentences.filter((x) => !CONDITION.test(x)).flatMap((x) => { const own = ownSubject(x); return x.split(/[,;:]|\s(?:and|but|however|although|though|while|so)\s/i).filter((clause) => { if (!own && PART_PREMIUMS_RESUMED.test(clause)) partOnly.add(clause); return own || !aboutSomethingElse(clause); }); }).filter((clause) => !NO_FACT_CLAUSE.test(clause));
  if (clauses.some((clause) => COVER_GOES_ON.some((re) => re.test(clause)) || MORE_FACTS.test(clause))) return "cover";
  return clauses.some((clause) => PREMIUMS_RESUMED.test(clause) && !partOnly.has(clause)) ? "resumed" : clauses.some((clause) => PAYMENT_RECEIVED.test(clause)) ? "received" : null;
}

import type { LapseNotice, LapseNoticeDoc } from "@/lib/policies/lapse-notice-line";
export type { LapseNotice, LapseNoticeDoc };

/** The person's own notices (a notice or an insurer's letter, linked to them, current) that print the policy lapsed or ended. Notices are short: only the
 * first three pages are read. */
export async function lapseNoticesFor(accountId: string, familyMemberId: string): Promise<LapseNoticeDoc[]> {
  const docs = await query<Omit<LapseNoticeDoc, keyof LapseNotice>>(
    `SELECT p.id::text AS id,p.product_name,p.original_filename,p.insurer,p.document_role,p.policy_number FROM policies p
      WHERE p.account_id=$1 AND p.document_role IN ('other','insurer_letter') AND p.processing_status='ready' AND p.superseded_at IS NULL AND ${activePredicate("p")}
        AND EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=$2 AND pm.source<>'scheme_reference_match')
      ORDER BY p.created_at DESC LIMIT 12`, [accountId, familyMemberId]);
  if (!docs.rows.length) return [];
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(
    `SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) AND page_number<=3 ORDER BY page_number`,
    [accountId, docs.rows.map((d) => d.id)]);
  const notices = docs.rows.flatMap((d) => {
    const notice = lapseNoticeOf(pages.rows.filter((p) => p.policy_id === d.id).map((p) => ({ page: p.page_number, text: p.text ?? "" })));
    if (!notice) return [];
    const mine = pages.rows.filter((p) => p.policy_id === d.id).map((p) => ({ page: p.page_number, text: p.text ?? "" }));
    // The sentence is what ends the policy on Home and Premiums (policy-dates-load.ts): none when the notice says cover goes on.
    const goesOn = coverGoesOnSaid(mine);
    const sentence = goesOn ? null : lapseNoticeSentence(mine, notice.printed);
    return [{ ...d, ...notice, ...(sentence ? { sentence } : {}), ...(goesOn ? { goesOn } : {}) }];
  });
  // A later paper of theirs for the same policy (its printed number, and its insurer when both print one) that says it was
  // reinstated undoes the notice, whatever role it was read as (TE2 round 139 #2: a "Confirmation of Reinstatement" stored
  // as a schedule beside the lapse notice).
  const numbers = [...new Set(notices.map((n) => normalizedIdentifier(n.policy_number)).filter(Boolean))];
  if (!numbers.length) return notices;
  const others = await query<{ id: string; insurer: string | null; policy_number: string | null }>(
    `SELECT p.id::text AS id,p.insurer,p.policy_number FROM policies p
      WHERE p.account_id=$1 AND p.processing_status='ready' AND p.superseded_at IS NULL AND ${activePredicate("p")} AND p.policy_number IS NOT NULL
        AND EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=$2 AND pm.source<>'scheme_reference_match')
      ORDER BY p.created_at DESC LIMIT 40`, [accountId, familyMemberId]);
  const same = others.rows.filter((o) => numbers.includes(normalizedIdentifier(o.policy_number)));
  if (!same.length) return notices;
  const otherPages = await query<{ policy_id: string; page_number: number; text: string }>(
    `SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) AND page_number<=3 ORDER BY page_number`,
    [accountId, same.map((o) => o.id)]);
  const sameInsurer = (a: string | null, b: string | null) => !a || !b || a.trim().toLowerCase() === b.trim().toLowerCase();
  return notices.filter((n) => !same.some((o) => o.id !== n.id && normalizedIdentifier(o.policy_number) === normalizedIdentifier(n.policy_number) && sameInsurer(o.insurer, n.insurer)
    && reinstatedSince(otherPages.rows.filter((p) => p.policy_id === o.id).map((p) => ({ page: p.page_number, text: p.text ?? "" })), n.printed)));
}
