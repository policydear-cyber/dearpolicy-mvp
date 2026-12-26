/** A cover whose every document starts after today (TE2 round 67 #2: a visitor's medical plan printed "1 Jan 2027 to 30 Jun
 * 2027" showed "Covered" on Home on 22 Dec 2026). DC's rule that every policy stays in force (31 Oct) is about end dates;
 * a printed start that has not come yet is a fact of the document, so Home says "Starts <date>" in place of "Covered".
 *
 * Fails toward "Covered": a cover any of whose policies is not tied to a document, a document with no printed start, or a
 * document that has started (a current schedule beside next year's renewal notice), is not a cover that has yet to start. */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { coverStartsLater } from "@/lib/coverage/cover-starts-later";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

export type TileDocuments = { docs: Map<string, Set<string>>; untied: Set<string> };
export const tileDocuments = (): TileDocuments => ({ docs: new Map(), untied: new Set() });

/** Note a document behind a category's tile. A tile part with no document makes its category untied. */
export function noteTileDocument(t: TileDocuments, category: string, documentId: string | null | undefined): void {
  if (!documentId) { t.untied.add(category); return; }
  const set = t.docs.get(category) ?? new Set<string>();
  set.add(documentId);
  t.docs.set(category, set);
}

/** A category's tile is rebuilt from new parts: what was noted for it before is dropped. */
export function resetTileDocuments(t: TileDocuments, category: string): void {
  t.docs.delete(category);
  t.untied.delete(category);
}

/** The categories whose every document prints a start after today, each with the earliest of those starts as printed text.
 * `starts`: each document's printed start (policies.effective_date). `today`: a day count (singaporeDay). */
export function notStartedCategories(t: TileDocuments, starts: ReadonlyMap<string, string | null>, today: number): Map<string, string> {
  const out = new Map<string, string>();
  for (const [category, ids] of t.docs) {
    if (t.untied.has(category) || !ids.size) continue;
    const days = [...ids].map((id) => dayOf(starts.get(id) ?? null));
    if (days.some((d) => d == null || d <= today)) continue;
    out.set(category, dayText(Math.min(...(days as number[]))));
  }
  return out;
}

/** A tile's policy names, each named with its start where every document behind it prints a start after today
 * ("MumAndBaby Care (starts 15 Jan 2027)"), beside a policy in force on the same tile (TE2 round 100 #3). A name with any
 * document not known, not dated or started, and every name of a tile that has not started at all (its own "Starts" line
 * says it), stay as they are. */
export function namesWithStarts(names: ReadonlyMap<string, string> | undefined, docs: ReadonlyMap<string, ReadonlySet<string | null>> | undefined,
  starts: ReadonlyMap<string, string | null>, today: number, wholeTileLater = false): string[] {
  // A policy in force is named first, so a card with room for one name names what covers now.
  const out = [...(names ?? new Map<string, string>()).entries()].map(([key, name]) => {
    const ids = docs?.get(key);
    if (wholeTileLater || !ids?.size || [...ids].some((id) => !id)) return name;
    const days = [...ids].map((id) => dayOf(starts.get(id!) ?? null));
    if (days.some((d) => d == null || d <= today)) return name;
    return `${name} (starts ${dayText(Math.min(...(days as number[])))})`;
  });
  return [...out.filter((n) => !/ \(starts [^()]+\)$/.test(n)), ...out.filter((n) => / \(starts [^()]+\)$/.test(n))];
}

/** A tile's parts, each with its start where every document behind it prints a start after today, and the tile's total
 * without them: a plan that starts next month pays nothing today, so its sum is no part of what the person is covered for
 * now (layman loop, 26 Dec: the total was the sum of a plan in force and one from January). `docsOf`: the documents behind a
 * part, or nothing where they are not known, which leaves the part as it is. A total that is not the plain sum of the
 * parts can't have one taken out of it, so none is given. */
export function partsWithStarts<P extends { amount: number | null }>(parts: P[], total: number | null, docsOf: (part: P) => readonly (string | null | undefined)[] | undefined,
  starts: ReadonlyMap<string, string | null>, today: number): { parts: (P & { startsText?: string })[]; total: number | null; later: boolean } {
  const out = parts.map((p): P & { startsText?: string } => {
    const days = (docsOf(p) ?? []).map((id) => (id ? dayOf(starts.get(id) ?? null) : null));
    return days.length && days.every((d) => d != null && d > today) ? { ...p, startsText: dayText(Math.min(...(days as number[]))) } : p;
  });
  const now = out.filter((p) => !p.startsText);
  if (now.length === out.length) return { parts, total, later: false };
  const sum = (list: { amount: number | null }[]) => list.reduce((t, p) => t + (p.amount ?? 0), 0);
  return { parts: out, total: total != null && now.length && Math.abs(sum(out) - total) < 0.005 && now.every((p) => p.amount != null) ? sum(now) : null, later: true };
}

/** The roles whose printed start dates the cover itself: a schedule or certificate. A wording, summary, notice or receipt
 * prints dates of its own (Critic on PR 1136, LOW), so it never makes a cover not yet started. */
const DATING_ROLES: ReadonlySet<string> = new Set(["personal_schedule", "schedule", "certificate"]);
/** The roles that add to a policy from their own date: an endorsement, or a rider issued as its own paper. */
const AMENDING_ROLES: ReadonlySet<string> = new Set(["endorsement", "rider"]);
/** An insurer's letter saying the cover has yet to start ("Your cover has not started yet.", TE2 round 211 #2) is no sign that the
 * policy is in force. Any other letter of the policy still is: a letter about this year's cover may be all there is of it beside
 * next year's schedule. */
const NOT_BEGUN = /(?:^|[.!?:]\s+|,\s+)(?:(?:please\s+note|we\s+confirm)\s+(?:that\s+)?)?(?:your|this|the)\s+(?:new\s+)?(?:cover(?:age)?|(?:(?!rider\b)[a-z-]+\s+){0,3}(?:policy|plan|insurance))\s+(?:(?:has|have)\s+not\s+(?:yet\s+)?(?:started|begun)|(?:is|are)\s+not\s+(?:yet\s+in\s+force|in\s+force\s+yet)|(?:does|will)\s+not\s+(?:start|begin)\s+(?:until|before)|(?:will\s+(?:not\s+)?)?(?:starts?|begins?)\s+on)\b/i;
export const NOT_BEGUN_SQL = "(has|have|is|are|does|will)[[:space:]]+not[[:space:]]|(start|begin)s?[[:space:]]+on";
/** The letter also speaks of cover there is now, or of an added part. */
const HAS_COVER = /\bin\s+force\b(?!\s+yet)|\b(?:riders?|current(?:ly)?|until\s+then|in\s+the\s+meantime|this\s+year)\b|\bcover(?:age)?\s+started\b/i;
const saysNotBegun = (d: StartDocument, today: number) => { const t = (d.letter_text ?? "").replace(/\s+/g, " "); if (!NOT_BEGUN.test(t) || NOT_FIRST.test(t) || HAS_COVER.test(t.replace(/\bnot\s+(?:yet\s+)?in\s+force\b/gi, " "))) return false;
  // "Your cover starts on 1 June 2025." of a policy begun long ago: every start it prints must be to come.
  return [...t.matchAll(new RegExp(String.raw`\b(?:start|begin)s?\s+on\s+(${PRINTED_DATE})`, "giu"))].every((m) => (dayOf(m[1]) ?? -Infinity) > today); };
export type StartDocument = { id: string; document_role: string | null; effective_date: string | null; policy_number: string | null; /** The pages of a paper that is no schedule but may print the cover's own period. */ period_text?: string | null; /** Its pages that may print a later start of the cover itself (cover-starts-later.ts). */ start_text?: string | null; /** An insurer's letter that may say the cover has yet to start. */ letter_text?: string | null };
const numberKey = (n: string | null) => (n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** A confirmation e-mail or welcome letter often is the only paper of a trip: "You are covered for this trip. Period of cover:
 * 05/01/2027 to 19/01/2027" (TE2 round 186 #2, "Covered" eleven days early). It dates the cover where a line of its own prints
 * the period, from the very day the document was read to start on, and nothing on it speaks of a renewal or an earlier cover. */
const PERIOD_LINE = new RegExp(String.raw`^(?:period\s+of\s+(?:cover(?:age)?|insurance|travel)|(?:cover(?:age)?|policy|insurance|travel|trip)\s+(?:period|dates?)|travel\s+dates?)\s*[:\-–]?\s*(?:from\s+)?${PRINTED_DATE}\s*(?:to|until|till|-|–)\s*${PRINTED_DATE}`, "iu");
const NOT_FIRST = /\brenew\w*|\bprevious\w*|\bcontinu\w*|\bexisting\b|\bextend\w*|\bextension\b|\balready\b|\bsince\b/i;
export const PERIOD_ROLES: readonly string[] = ["welcome_letter"];
function printsOwnPeriod(d: StartDocument): boolean {
  if (!d.period_text || (d.document_role && !PERIOD_ROLES.includes(d.document_role)) || NOT_FIRST.test(d.period_text)) return false;
  const starts = d.period_text.split("\n").flatMap((l) => { const m = PERIOD_LINE.exec(l.replace(/\s+/g, " ").trim()); return m ? [dayOf(m.slice(1).find(Boolean))] : []; });
  return starts.length > 0 && starts.every((x) => x != null && x === dayOf(d.effective_date));
}

/** Each tile document's printed start, or null where it cannot say the cover has not started: a role that does not date the
 * cover, or another document of the same printed policy number (a superseded schedule included) that has started or prints
 * no start. An early renewal schedule that supersedes today's is not cover that starts later (Critic on PR 1136, MED). `others`:
 * the household's documents sharing a policy number with the tile documents, superseded ones too. */
export function datedStarts(tileDocs: StartDocument[], siblings: StartDocument[], today: number): Map<string, string | null> {
  const own = (d: StartDocument): StartDocument => {
    const later = DATING_ROLES.has(d.document_role ?? "") ? coverStartsLater(d.start_text, d.effective_date) : null;
    return later == null ? d : { ...d, effective_date: new Date(later * 86_400_000).toISOString().slice(0, 10) };
  };
  const docs = tileDocs.map(own), others = siblings.map(own);
  const out = new Map<string, string | null>();
  for (const d of docs) {
    const key = numberKey(d.policy_number);
    const startedSibling = !!key && others.some((o) => o.id !== d.id && numberKey(o.policy_number) === key && ((dayOf(o.effective_date) ?? -Infinity) <= today) && !saysNotBegun(o, today));
    // An endorsement dated after today, beside the started schedule or certificate of the same policy: a cover found only
    // on the endorsement is what it adds from that date ("adds a Critical Illness Rider with effect from 01/01/2027":
    // TE2 round 148 saw it "Covered" a week early). The policy's own covers stay tied to the started schedule too, so
    // they stay "Covered"; with no such schedule on file the endorsement may restate cover in force, and says nothing.
    // A paper stored as a separate rider is the same (TE2 on #1404). Where the schedule itself has yet to start, what the
    // endorsement adds starts no sooner than the policy: the later of the two dates (Critic on #1404).
    const base = !AMENDING_ROLES.has(d.document_role ?? "") || !key || (dayOf(d.effective_date) ?? -Infinity) <= today ? []
      : others.filter((o) => o.id !== d.id && numberKey(o.policy_number) === key && DATING_ROLES.has(o.document_role ?? ""));
    const baseDays = base.map((o) => dayOf(o.effective_date));
    const amends = base.length > 0 && baseDays.every((x) => x != null);
    const earliestBase = amends ? base.reduce((a, o) => (dayOf(o.effective_date)! < dayOf(a.effective_date)! ? o : a)) : null;
    const amendedFrom = amends ? (dayOf(earliestBase!.effective_date)! > dayOf(d.effective_date)! ? earliestBase!.effective_date : d.effective_date) : null;
    out.set(d.id, amends ? amendedFrom : (DATING_ROLES.has(d.document_role ?? "") || printsOwnPeriod(d)) && !startedSibling ? d.effective_date : null);
  }
  return out;
}
