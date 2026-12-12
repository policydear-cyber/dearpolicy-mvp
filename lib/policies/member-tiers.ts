/**
 * Round 5: which column of a multi-column benefit table applies to each
 * person a document names -- the plan tier ("Plan A") or person class
 * ("Child", "Dependants", "Adult", "Private hospital") -- and, for a
 * personal hospital plan, the cover the Portfolio shows when the reading only
 * states it as a table row ("Policy year limit S$2,000,000").
 *
 * The choice is read from the document itself: the clause that names the
 * person ("Lim Kai Ting (child)", "Eligible employee: Lim Wei Jie, ..., Plan A",
 * "Dependants enrolled: spouse Tan Mei Ling") or the plan particulars line
 * ("Plan ShieldCare Premier (Private hospital) ..."). Nothing is guessed: a
 * person whose tier is not printed keeps benefit_tier NULL and every column
 * stays a candidate (see tierApplies in ./benefit-catalog).
 */
import { termFiguresDifferByPlan } from "@/lib/insurance/scale-limit";
import { query } from "@/lib/db/client";
import { ensureEvidenceSchema } from "@/lib/documents/evidence";
import { normalizeCoverageCategory } from "@/lib/insurance";
import { selectTierRows, tierApplies } from "./benefit-catalog";

const flat = (text: string) => text.replace(/\s+/g, " ").trim();
/** "Plan A (Grade M2 and above)" -> "Plan A"; the shortest printed form of a column. */
export const baseLabel = (tier: string) => flat(tier.replace(/\([^)]*\)\s*$/, "")) || flat(tier);
const shortestOf = (tiers: string[]) => [...tiers].sort((a, b) => baseLabel(a).length - baseLabel(b).length)[0];

/** The clause of the document that names this person: bounded by ; . or a
 * line break, at most ~60 characters before and ~160 after the name. */
export function personClause(text: string, name: string, others: string[] = []): string | null {
  // A short bracket wrapped onto the next line ("Cy Lee" / "(child)") is read with the line it ends.
  const hay = text.replace(/[ \t]+/g, " ").replace(/ ?\n ?(?=\([^()\n]{2,30}\))/g, " ");
  const index = hay.toLowerCase().indexOf(flat(name).toLowerCase());
  if (index < 0) return null;
  let before = hay.slice(Math.max(0, index - 60), index);
  let after = hay.slice(index, index + name.length + 160);
  // The clause is this person's alone: it starts after any other named person before them (and that person's own bracket,
  // "Ben Lee (spouse), Cy Lee"), and stops at the field label that starts the next named person's list ("Employee: Ann Lee
  // Dependants covered: Ben Lee (spouse)"), or at that person's name. Otherwise one person's "(child)" or "(spouse)" was
  // read as everyone's on the line (fresh review 12 Dec: the employee was given the Dependants column).
  for (const other of others.map(flat).filter((o) => o && o.toLowerCase() !== flat(name).toLowerCase())) {
    const b = before.toLowerCase().lastIndexOf(other.toLowerCase());
    // What stands between the previous person and this one is that person's (their bracket, or a plan printed after their
    // name with no bracket: "Spouse: Ben Lee Plan B   Employee: Ann Lee Plan A"), except this person's own field label right
    // before their name, which is kept without any plan words before it (Test engineer #666, F3).
    if (b >= 0) {
      const rest = before.slice(b + other.length), label = /([A-Za-z][A-Za-z ]{1,40}:\s*)$/.exec(rest)?.[1] ?? "";
      // A plan printed there with no bracket may be the previous person's or this one's ("Benefit plan: Plan 2 Employee:
      // Ann Lee"): it is not read for either, and the field label is not used to pick a column without it, so the document
      // asks rather than give the plain "Employee" column to someone on Plan 2 (Test engineer #666, note 1).
      before = /\bplan\s+[a-z0-9+]{1,3}\b/i.test(rest.replace(/\([^()]*\)/g, " ")) ? "" : label;
    }
    const a = after.toLowerCase().indexOf(other.toLowerCase(), name.length);
    if (a >= 0) { const head = after.slice(0, a), label = /(?:^|[\s,;)])([A-Za-z][A-Za-z ]{1,40}:\s*)$/.exec(head.slice(name.length)); after = label ? head.slice(0, head.length - label[1].length) : head; }
  }
  const sentence = [...before.matchAll(/\.\s/g)].pop();
  const start = Math.max(before.lastIndexOf(";"), before.lastIndexOf("\n"), sentence ? sentence.index! + 1 : -1);
  const endMatch = after.slice(name.length).search(/;|\n|\.(?:\s|$)/);
  return flat(before.slice(start + 1) + (endMatch < 0 ? after : after.slice(0, name.length + endMatch)));
}

/** Picks the column label for one person, or null when the document does not
 * say. Pure. */
export function pickMemberTier(args: { tiers: string[]; clause: string | null; relationshipHint?: string | null; particulars?: string[]; name?: string }): string | null {
  const tiers = [...new Set(args.tiers.filter(Boolean))];
  if (!tiers.length) return null;
  const clause = (args.clause ?? "").toLowerCase();
  const hint = (args.relationshipHint ?? "").toLowerCase();
  const isChild = /\b(?:child|son|daughter)\b/.test(clause) || /^(?:child|son|daughter)$/.test(hint);
  const isSpouse = !isChild && (/\b(?:spouse|wife|husband)\b/.test(clause) || /^(?:spouse|wife|husband)$/.test(hint));
  const matching = (pattern: RegExp) => tiers.filter((t) => pattern.test(t));
  const asClass = (found: string[]) => (found.length ? baseLabel(shortestOf(found)) : null);
  const plan = clause.match(/\bplan\s+([a-z0-9]{1,3})\b(?!\w)/i);
  const byPlan = () => {
    if (!plan) return null;
    const key = "plan " + plan[1].toLowerCase();
    const found = tiers.filter((t) => tierApplies(t.toLowerCase(), key));
    return found.length ? shortestOf(found).slice(0, key.length) : null;
  };
  if (isChild) return asClass(matching(/\bchild(?:ren)?\b/i)) ?? asClass(matching(/\bdependants?\b/i));
  if (isSpouse) return asClass(matching(/\bspouse\b/i)) ?? asClass(matching(/\bdependants?\b/i)) ?? asClass(matching(/\badults?\b/i));
  const planned = byPlan();
  if (planned) return planned;
  // The person's own field label, printed right before their name, is a column's own heading ("Employee: Ann Lee" under
  // "Employee | Dependants"): that column, once the clause names no child, spouse or plan
  // (a plan printed for the person, "Employee: Ann Lee ... Benefit plan: Plan 2", is the finer column and wins).
  if (args.name) {
    const at = clause.indexOf(flat(args.name).toLowerCase()), label = at >= 0 ? /([a-z][a-z ]{1,30}?)\s*:\s*$/.exec(clause.slice(0, at))?.[1].trim() : null;
    const singular = (t: string) => t.toLowerCase().replace(/s$/, "");
    const own = label ? tiers.filter((t) => singular(baseLabel(t)) === singular(label)) : [];
    if (own.length === 1) return baseLabel(own[0]);
  }
  // A plan particulars line that prints a column's own heading
  // ("Plan  ShieldCare Premier (Private hospital) with ...").
  for (const line of args.particulars ?? []) {
    const lower = flat(line).toLowerCase();
    const found = tiers.filter((t) => lower.includes(baseLabel(t).toLowerCase()));
    if (found.length === 1) return baseLabel(found[0]);
  }
  return asClass(matching(/\badults?\b/i));
}

/** The document's plan particulars lines ("Plan ...", "Plan type ..."). */
export function particularsLines(text: string): string[] {
  return [...text.matchAll(/(?:^|\n)[ \t]*(?:plan|plan\s+type|ward\s+class|class\s+of\s+cover)\b[^\n]{3,200}/gi)].map((m) => m[0].trim());
}

/** Writes policy_members.benefit_tier for the people this document linked,
 * then (personal hospital plans only) a cover row from the schedule's
 * policy-year limit when the reading left none the Portfolio can show.
 * Idempotent: recomputed on every read. */
export async function applyMemberTiers(args: {
  accountId: string; policyId: string; text: string;
  people: { name: string; memberId: string; relationshipHint?: string | null }[];
  policyType: string | null; productName: string | null; personalCoverageConfirmed: boolean;
}) {
  if (!args.people.length) return { assigned: 0, derived: 0 };
  await ensureEvidenceSchema();
  const tierRows = (await query<{ tier: string }>(
    `SELECT DISTINCT tier FROM policy_benefits WHERE account_id=$1 AND policy_id=$2 AND tier IS NOT NULL`, [args.accountId, args.policyId])).rows;
  const tiers = tierRows.map((r) => r.tier);
  const particulars = particularsLines(args.text);
  const chosen = new Map<string, string | null>();
  let assigned = 0;
  for (const person of args.people) {
    const tier = pickMemberTier({ tiers, clause: personClause(args.text, person.name, args.people.map((p) => p.name)), relationshipHint: person.relationshipHint, particulars, name: person.name });
    chosen.set(person.memberId, tier);
    // A tier the household chose on the Policies screen (user_declared) is
    // authoritative; a re-read of the document never overwrites it.
    await query(`UPDATE policy_members SET benefit_tier=$3 WHERE account_id=$1 AND policy_id=$2 AND family_member_id=$4
                  AND NOT (source='user_declared' AND benefit_tier IS NOT NULL)`,
      [args.accountId, args.policyId, tier, person.memberId]);
    if (tier) assigned++;
  }
  let derived = 0;
  const category = args.policyType ? normalizeCoverageCategory(args.policyType) : null;
  if (!args.personalCoverageConfirmed || category !== "Hospitalisation") return { assigned, derived };
  // A limit row whose quote prints one figure per plan is no person's limit until its column is known (FWD re-read 5 Nov).
  const limits = (await query<{ id: string; value: string; currency: string | null; source_page: number | null; quote: string | null; tier: string | null; passage_verified: boolean | null }>(
    `SELECT id,formula_value::text AS value,currency,source_page,quote,tier,passage_verified FROM policy_benefits
      WHERE account_id=$1 AND policy_id=$2 AND row_kind='policy_year_limit' AND formula_value IS NOT NULL ORDER BY source_page,id`,
    [args.accountId, args.policyId])).rows.filter((l) => !!l.tier || !termFiguresDifferByPlan(l.quote));
  const printed = flat(args.text).toLowerCase();
  for (const person of args.people) {
    const shown = await query(`SELECT 1 FROM policy_coverages WHERE account_id=$1 AND policy_id=$2 AND family_member_id=$3 AND category=$4 AND confirmed AND evidence_verified`,
      [args.accountId, args.policyId, person.memberId, category]);
    if (shown.rows.length) continue;
    const tier = chosen.get(person.memberId) ?? null;
    const candidates = selectTierRows(limits.map((l) => ({ ...l, policyId: args.policyId, benefitName: "policy year limit", sourcePage: l.source_page })), () => tier);
    if (!candidates.length || new Set(candidates.map((c) => Number(c.value) + "|" + (c.currency ?? ""))).size !== 1) continue;
    const limit = candidates[0];
    // The Portfolio row is only as good as its evidence: the table row was
    // verified on its page, and the person's name is printed in this document.
    const verified = limit.passage_verified === true && printed.includes(flat(person.name).toLowerCase());
    await query(
      `INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,notes,source_page,authority,confirmed,evidence_text,evidence_verified)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'personal_document',$10,$11,$10)`,
      [args.accountId, args.policyId, person.memberId, category, Number(limit.value), limit.currency, args.productName,
        "Policy-year limit" + (limit.tier ? " (" + limit.tier + ")" : "") + " from the table of benefits; hospital bills are otherwise paid as charged, after the deductible and co-insurance",
        limit.source_page, verified, limit.quote]);
    derived++;
  }
  return { assigned, derived };
}
