/**
 * An insurer's warning that a premium is unpaid and the policy will lapse on a printed date unless it is paid ("Your
 * premium of S$1,560.00 due on 01/11/2026 has not been received… If we do not receive the premium by 31/12/2026, the
 * policy will lapse."). Reading files it as a notice ("other", lib/documents/messy.ts statusNoticeRole), never as cover,
 * so the one deadline a household must act on showed nowhere (TE2 round 130 #1). The policy is still in force: this is
 * a date to pay by, never a lapse, never cover, and never an amount (the notice proves only the date it prints).
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { dayOf } from "@/lib/policies/policy-dates";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { printedPolicyLapse } from "@/lib/policies/printed-lapse";

/** A printed date: "31 December 2026", "31 Dec 2026", "31/12/2026", "31-12-2026", "2026-12-31". */
const DATE = String.raw`(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})`;
/** The premium is said to be unpaid, as a fact. */
const UNPAID = /\b(?:premium|contribution|payment)s?\b(?:[^.]|\.\d|\d\.){0,120}?\b(?:has|have)\s+not\s+(?:yet\s+)?been\s+(?:received|paid)\b|\b(?:premium|contribution)s?\b(?:[^.]|\.\d|\d\.){0,80}?\b(?:is|are|remains?)\s+(?:still\s+)?(?:unpaid|outstanding|overdue)\b|\b(?:unpaid|outstanding|overdue)\s+(?:premium|contribution)s?\b|\bwe\s+have\s+not\s+(?:yet\s+)?received\s+(?:your|the)\s+(?:premium|contribution|payment)/i;
/** The sentence that says when the policy lapses: "the policy will lapse", "your policy lapses on", "before your policy
 * lapses", "the grace period ends on". The date is taken from this sentence only. */
const LAPSE_SENTENCE = /\b(?:policy|plan|contract|cover(?:age)?)\s+(?:will|shall|would)\s+lapse\b|\b(?:policy|plan|contract)\s+lapses\s+on\b|\bbefore\s+(?:your|the|this)\s+(?:policy|plan|contract)\s+lapses\b|\bgrace\s+period\s+(?:ends|expires|will\s+end|will\s+expire)\b|\b(?:policy|plan|contract)\s+will\s+be\s+(?:terminated|cancelled)\s+if\b/i;
/** The page says the premium was paid after all, or the policy came back: no warning stands. */
const SETTLED = /\b(?:thank\s+you\s+for\s+your\s+(?:payment|premium)|(?:premium|payment)\s+(?:has\s+been|was)\s+received|(?:was|has\s+been|is\s+now)\s+reinstated)\b/i;
const NOT_A_FACT = /\b(?:illustrat\w*|example|e\.g\.|sample|specimen|hypothetical)\b/i;
const PART = /\b(?:riders?|supplementary|add-?on)\b/i;

export type LapseWarning = { /** The printed date the policy lapses if the premium stays unpaid, as printed. */ lapsesOn: string; sentence: string };

/** What a notice prints about an unpaid premium and the date the policy lapses, or null. Pure. */
export function lapseWarningOf(pages: { page: number; text: string }[]): LapseWarning | null {
  const flat = pages.map((p) => p.text.replace(/\s+/g, " ")).join(" ");
  if (!UNPAID.test(flat) || SETTLED.test(flat)) return null;
  // A notice that the policy has already lapsed is a lapse notice (lib/policies/lapse-notice.ts), not a warning.
  if (printedPolicyLapse(pages)?.printed) return null;
  const heading = (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3);
  if (heading.some((l) => PART.test(l))) return null;
  const sentences = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/)).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
  const dated: LapseWarning[] = [];
  for (const sentence of sentences) {
    if (!LAPSE_SENTENCE.test(sentence) || NOT_A_FACT.test(sentence) || PART.test(sentence) || sentence.length > 260) continue;
    const dates = [...sentence.matchAll(new RegExp(DATE, "g"))].map((m) => m[1]).filter((d) => dayOf(d) != null);
    // One date only: "by 31/12/2026, the policy will lapse". Two dates ("due on 01/11 … lapse on 31/12") read as which is
    // which only when the lapse words come right before the later one.
    if (dates.length === 1) dated.push({ lapsesOn: dates[0], sentence });
    else if (dates.length > 1) {
      const m = new RegExp(String.raw`\b(?:lapse|lapses|ends|expires|end|expire)\s+(?:on|by)\s+` + DATE, "i").exec(sentence);
      if (m) dated.push({ lapsesOn: m[1], sentence });
    }
  }
  // Two different lapse dates on one notice: which one stands is not known, so none is said.
  const days = new Set(dated.map((d) => dayOf(d.lapsesOn)));
  return dated.length && days.size === 1 ? dated[0] : null;
}

export type LapseWarningDoc = LapseWarning & { id: string; product_name: string | null; insurer: string | null; policy_number: string | null; original_filename: string | null };

/** The person's own notices (a notice or an insurer's letter, linked to them, current) that warn a premium is unpaid and
 * the policy lapses on a date not yet passed. A warning whose policy has a premium paid on or after 92 days before that
 * date (the grace period it is about) is settled and left out. Notices are short: only the first three pages are read. */
export async function lapseWarningsFor(accountId: string, familyMemberId: string, today: number): Promise<LapseWarningDoc[]> {
  const docs = await query<Omit<LapseWarningDoc, keyof LapseWarning>>(
    `SELECT p.id::text AS id,p.product_name,p.original_filename,p.insurer,p.policy_number FROM policies p
      WHERE p.account_id=$1 AND p.document_role IN ('other','insurer_letter') AND p.processing_status='ready' AND p.superseded_at IS NULL AND ${activePredicate("p")}
        AND EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=$2 AND pm.source<>'scheme_reference_match')
        AND EXISTS(SELECT 1 FROM policy_pages pg WHERE pg.policy_id=p.id AND pg.account_id=p.account_id AND pg.page_number<=3 AND pg.text ~* 'laps|grace')
      ORDER BY p.created_at DESC LIMIT 12`, [accountId, familyMemberId]);
  if (!docs.rows.length) return [];
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(
    `SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) AND page_number<=3 ORDER BY page_number`,
    [accountId, docs.rows.map((d) => d.id)]);
  const found = docs.rows.flatMap((d) => {
    const w = lapseWarningOf(pages.rows.filter((p) => p.policy_id === d.id).map((p) => ({ page: p.page_number, text: p.text ?? "" })));
    const day = w ? dayOf(w.lapsesOn) : null;
    return w && day != null && day >= today ? [{ ...d, ...w }] : [];
  });
  if (!found.length) return [];
  const paid = await query<{ policy_number: string | null; payment_date: string }>(
    `SELECT policy_number,payment_date::text AS payment_date FROM premium_records WHERE account_id=$1 AND payment_date IS NOT NULL AND policy_number IS NOT NULL`, [accountId]);
  return found.filter((w) => {
    const n = normalizedIdentifier(w.policy_number), day = dayOf(w.lapsesOn)!;
    return !n || !paid.rows.some((r) => normalizedIdentifier(r.policy_number) === n && (dayOf(r.payment_date) ?? -1) >= day - 92);
  });
}
