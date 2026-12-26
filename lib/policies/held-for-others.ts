import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { documentName } from "@/lib/policies/document-name";
import { notDismissedCondition } from "@/lib/policies/name-dismissals";
import { dayOf, dayText } from "@/lib/policies/policy-dates";
import { printedPolicyOwner } from "@/lib/policies/premium-owner";
import { trustedPolicyStatePredicate } from "@/lib/policies/trusted";

/** A policy one of the family holds and pays for that covers somebody who is not in it, such as a live-in helper's: once its
 * insured was answered "Not in my family", its premium and end day were on no page (TE2 round 203 #3). Its cover is still
 * nobody's here, and its premium joins no total: the document's own premium line is quoted, and its end day said. */
export type HeldForOther = { /** Its policy number in letters and digits, else its document. */ policy: string; name: string; /** The family member its papers print as holder or employer. */ holderId: string; holder: string;
  /** Its premium line, as printed; null when none, or two, are printed. */ premium: string | null; endsText: string | null; ended: boolean;
  /** Nobody has yet said that its insured is not in the family. */ open: boolean };

const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
const EMPLOYER = /^[ \t]*(?:name[ \t]+of[ \t]+)?employer(?:['’]s[ \t]+name)?[ \t]*[:：][ \t]*([^\n]+)$/gim;
const OWNER_LINE = /^[ \t]*(?:name[ \t]+of[ \t]+)?(?:policy[ \t]*owner|policy[ \t]*holder|proposer|payor|payer)\b[^:：\n]{0,30}[:：][ \t]*\S/im;
/** The one name the papers print as policyholder, else as employer. Pure. */
export function printedHolder(pages: readonly string[]): string | null {
  const owner = printedPolicyOwner(pages);
  if (owner) return owner;
  // Two different owners, or one that is not a plain name: the employer line does not settle it.
  if (pages.some((t) => OWNER_LINE.test(t))) return null;
  const names = new Set(pages.flatMap((t) => [...t.matchAll(EMPLOYER)].map((m) => key(m[1].split(/\s{2,}|\t|[|(,;]/)[0]))));
  return names.size === 1 ? [...names][0] : null;
}

const MONEY = String.raw`(?:[A-Z]{1,3}\s?)?(?:\p{Sc}|\b[A-Z]{2,3}\b)?\s?\d[\d,]*(?:\.\d{1,2})?`;
const PREMIUM = new RegExp(String.raw`^(?:(?:total|annual|yearly|monthly|gross)\s+){0,2}premium(?:\s+(?:payable|paid|due|amount))?(?:\s*\([^)\d]{2,30}\))?\s*:\s*(?=[^\d]{0,5}\d)(?=.*(?:\p{Sc}|\b[A-Z]{3}\s?\d|\bRM))${MONEY}(?:\s+(?:for|per|a|an|every|each|in|including|inclusive|yearly|monthly|annually|\()[^:]{0,60})?$`, "iu");
/** Not what this policy costs now: another year's price, a rate, or a price with a condition. */
const NOT_ITS_PRICE = /\b(?:previous|last|expiring|old|second|third|next|following|first|subsequent|renewal)\s+(?:policy\s+)?(?:year|period|term|month)s?\b|\bper\s+(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|\d)|\bif\b|\b(?:sum\s+(?:assured|insured)|year-old|aged?)\b/iu;
/** A price under one of these is not the policy's own: an example's, a rider's or another plan's. */
const ANOTHER_PART = /\b(?:examples?|illustrat\w+|sample|specimen|optional|riders?|add-?ons?|supplementary|quot(?:e|es|ation)|compare|comparison|other\s+plans?|for\s+reference)\b/i;
const SUM = /(?:\p{Sc}|\b[A-Z]{3}\s?|\bRM\s?)(\d[\d,]*(?:\.\d{1,2})?)/gu;
/** "Premium: S$480.00 for 26 months", when no other premium is printed in any shape (a tax inside it aside). Pure. */
export function printedPremiumLine(pages: readonly string[]): string | null {
  const all = pages.flatMap((t) => t.split("\n")).map((l) => l.replace(/\s+/g, " ").trim().replace(/\.$/, "")).filter(Boolean), lines = all.filter((l) => /^(?:\w+\s+){0,3}premium\b[^:]{0,40}:\s*\D{0,5}\d/i.test(l));
  const said = [...new Set(lines)];
  if (said.length !== 1 || !PREMIUM.test(said[0]) || NOT_ITS_PRICE.test(said[0])) return null;
  const sums = (l: string) => [...l.matchAll(SUM)].map((m) => Number(m[1].replace(/,/g, ""))), own = sums(said[0])[0];
  if (all.some((l) => l !== said[0] && /\bpremiums?\b/i.test(l) && !/\b(?:gst|vat|tax|levy|waive[rd]?|refund\w*)\b/i.test(l) && sums(l).some((n) => n !== own))) return null;
  // Its heading: the short lines with no value of their own right above it.
  const at = all.indexOf(said[0]);
  return all.slice(Math.max(0, at - 3), at).some((l) => l.split(" ").length <= 6 && !/[:.\d]/.test(l) && ANOTHER_PART.test(l)) ? null : said[0];
}

const NUMBER = (alias: string) => `regexp_replace(lower(coalesce(${alias}.policy_number,'')),'[^a-z0-9]','','g')`;
export async function heldForOthers(accountId: string, today: number): Promise<HeldForOther[]> {
  const kept = await notDismissedCondition("pd");
  const rows = (await query<{ id: string; product_name: string | null; original_filename: string; insurer: string | null; document_role: string | null; policy_number: string | null; ends: string | null; start: string | null; open: boolean; pages: string[] }>(
    `SELECT p.id::text AS id,p.product_name,p.original_filename,p.insurer,p.document_role,p.policy_number,p.renewal_or_expiry_date::text AS ends,p.effective_date::text AS start,
        ${kept ? `EXISTS(SELECT 1 FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id AND ${kept})` : "true"} AS open,
        ARRAY(SELECT coalesce(w.text,'') FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND (w.page_number<=6 OR w.text ~* 'premium') ORDER BY w.page_number LIMIT 40) AS pages
      FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND ${trustedPolicyStatePredicate("p")} AND p.superseded_at IS NULL AND p.processing_status='ready'
        AND p.document_role IN ('personal_schedule','schedule','certificate')
        AND EXISTS(SELECT 1 FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id)
        AND NOT EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id)
        AND NOT EXISTS(SELECT 1 FROM policies o JOIN policy_members om ON om.policy_id=o.id AND om.account_id=o.account_id
          WHERE o.account_id=p.account_id AND o.id<>p.id AND ${activePredicate("o")} AND o.document_role IN ('personal_schedule','schedule','certificate') AND length(${NUMBER("p")})>=4 AND ${NUMBER("o")}=${NUMBER("p")})
      ORDER BY p.effective_date DESC NULLS LAST,p.created_at DESC,p.id LIMIT 20`, [accountId])).rows;
  if (!rows.length) return [];
  const family = (await query<{ id: string; display_name: string }>(`SELECT id::text AS id,display_name FROM family_members WHERE account_id=$1 AND ${activePredicate()}`, [accountId])).rows;
  const seen = new Set<string>();
  return rows.flatMap((d) => {
    // The latest paper of a number speaks for it, also when it names another holder.
    const number = (d.policy_number ?? "").toLowerCase().replace(/[^a-z0-9]/g, "") || d.id;
    if (seen.has(number)) return [];
    seen.add(number);
    const holder = printedHolder(d.pages), who = holder ? family.filter((f) => key(f.display_name) === holder) : [];
    if (who.length !== 1) return [];
    const end = dayOf(d.ends);
    // One long over is no news.
    if (end != null && end < today - 60) return [];
    return [{ policy: number, name: documentName(d), holderId: who[0].id, holder: who[0].display_name, premium: printedPremiumLine(d.pages), endsText: end == null ? null : dayText(end), ended: end != null && end < today, open: d.open }];
  });
}
