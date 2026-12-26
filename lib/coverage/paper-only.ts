/** A kind of cover known only from a receipt, a statement or a welcome letter of the person's own policy. Home said "No cover
 * of these kinds was found" for Hospitalisation while a receipt for the hospital plan was on file (TE2 round 186 #1). A
 * receipt is no proof of what is covered, so it is never "Covered"; but it is no gap either. Home names the paper and what
 * would show the cover, and says no amount.
 *
 * Fails toward the gap line, as before: a type that is not plainly one kind, a period that has ended, a paper that speaks of a
 * refund, an end or an application still open, another person insured, or any other paper of that policy on file. */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { trustedPolicyStatePredicate } from "@/lib/policies/trusted";
import { normalizePersonName, planTileOf } from "@/lib/insurance";
import { lapseWarningTitle, maybeSameInsurer } from "@/lib/policies/lapse-warning";
import { printsAnotherInsured } from "@/lib/policies/letter-person";
import { insurerShortName, normalizedIdentifier } from "@/lib/policies/document-name";
import { dayOf } from "@/lib/policies/policy-dates";
import { PRINTED_DATE } from "@/lib/documents/letter-date";

const PAPERS: Record<string, string> = { premium_receipt: "a receipt", annual_statement: "a statement", renewal_statement: "a renewal notice", welcome_letter: "a welcome letter" };
const WELCOME = /\bwelcome\s+to\s+(?!our\s+(?:website|branch))\p{L}|\bwe\s+(?:have\s+|are\s+pleased\s+to\s+)(?:accepted|accept)\s+your\s+application\b|\byour\s+(?:cover|policy)\s+(?:has\s+)?started\s+on\b/iu;
/** A schedule or certificate whose kind was not read, "Welcome to" on its cover page: never "but not its schedule" (Critic). */
const ITS_SCHEDULE = /^\s*(?:(?:policy|benefit)\s+schedule|schedule(?:\s+of\s+(?:benefits?|cover(?:age)?|insurance))?|(?:policy\s+)?certificate(?:\s+of\s+(?:insurance|cover))?|benefits?\s+table)\s*:?\s*$/im;
/** Every day the paper prints is more than a year and a month past: it says nothing of today (Critic). */
const DAY = new RegExp(PRINTED_DATE, "giu");
const longPast = (text: string, today: number) => { const days = [...text.matchAll(DAY)].map((m) => dayOf(m[1])).filter((d): d is number => d != null); return days.length > 0 && days.every((d) => d < today - 396); };
/** Only a type that is nothing but the kind: "Hospital Cash" or "Travel and Personal Accident" gives none. */
const FILLER = /\b(?:insurance|assurance|policy|plan|cover(?:age)?|benefit|protection|personal|individual|family|group|private|basic|standalone|and|&)\b|[^\p{L}\s]/giu;
const KINDS: [RegExp, string][] = [
  [/^(?:hospitali[sz]ation|hospital(?: surgical)?|hospitali[sz]ation surgical|medical shield|integrated shield)$/, "Hospitalisation"],
  [/^(?:critical illness)$/, "Critical Illness"],
  [/^(?:life|term|term life|whole life|death)$/, "Death"],
  [/^(?:total permanent disability|total permanent disablement|tpd)$/, "Total Permanent Disability"],
  [/^accident$/, "Personal Accident"],
  [/^disability income$/, "Disability Income"],
];
/** The one main kind a policy's printed type is, or null. Pure. */
export function plainKind(type: string | null | undefined): string | null {
  if (!type?.trim()) return null;
  if (planTileOf(type) === "Travel") return "Travel";
  const left = type.toLowerCase().replace(FILLER, " ").replace(/\s+/g, " ").trim();
  return KINDS.find(([re]) => re.test(left))?.[1] ?? null;
}

/** Singapore's basic hospital scheme by its own name, whatever type was read: it has no schedule to upload, so none is asked
 * for (TE2 round 191 #2). The whole name: an Integrated Shield Plan that includes it is a policy of its own. */
const SCHEME = /^\s*medishield(?:\s+life)?(?:\s+(?:scheme|insurance|cover(?:age)?))?\s*$/i;

/** The paper says the policy is over, money came back, or nothing is agreed yet. */
const NOT_HELD = /\brefund\w*|\b(?:cancell?ed|lapsed|surrendered|terminated|expired)\b|\bhas\s+ended\b|\bapplication\s+(?:has\s+been\s+|was\s+)?received\b|\breceived\s+your\s+application\b|\bwe\s+(?:will|are)\s+(?:now\s+)?(?:review\w*|assess\w*|consider\w*|process\w*)\b|\bunder\s+(?:review|consideration)\b|\bdeclin\w*|\b(?:unable\s+to|cannot|can\s+not)\s+(?:offer|accept|insure|cover)\b|\bquot(?:e|ation)\b|\bproposal\b|\bonce\s+(?:we|you|your)\b|\bsubject\s+to\s+(?:our\s+)?(?:approval|acceptance|underwriting)\b/i;

const ENDED = /\b(?:has|have|had|was|were|is)\s+(?:now\s+|already\s+)?(?:been\s+)?(?:cancell?ed|lapsed|surrendered|terminated|ended|expired|matured)\b|\b(?:lapsed|ended|expired|matured)\s+on\b|\b(?:no\s+longer|not)\s+in\s+force\b|\bcame\s+to\s+an\s+end\b|\bno\s+longer\s+(?:covered|insured)\b/i;
/** "Your policy expires on 10/12/2026": over once every such day on the paper is past (Critic). */
const EXPIRES = new RegExp(String.raw`\b(?:expir(?:es|y(?:\s+date)?)|(?:policy|cover)\s+ends?|valid\s+(?:to|till|until))\s*(?:on\s+|:\s*)?${PRINTED_DATE}`, "giu");
const allPast = (text: string, today: number) => { const days = [...text.replace(/\s+/g, " ").matchAll(EXPIRES)].map((m) => dayOf(m.slice(1).find(Boolean) ?? null)); return days.length > 0 && days.every((d) => d != null && d < today); };
/** "Insured persons: Omar Haddad, Lina Haddad" names its people in one line: the payer is none of them (Critic). */
const INSURED_LINE = /^\s*(?:(?:insured|covered)\s+(?:persons?|members?|lives)|(?:lives|life|persons?|members?)\s+(?:assured|insured|covered))(?:\s*\([^)]*\))?\s*[:\t]\s*(\S.*)$/i;
const listsOthers = (text: string, name: string) => {
  const lists = text.split("\n").flatMap((l) => { const m = INSURED_LINE.exec(l); return m && /\p{L}{2}/u.test(m[1]) ? [normalizePersonName(m[1]).split(" ")] : []; });
  const mine = normalizePersonName(name).split(" ").filter(Boolean);
  return lists.length > 0 && mine.length > 0 && !lists.some((words) => mine.every((w) => words.includes(w)));
};

export type PaperOnly = { category: string; papers: string[]; title: string; /** A national scheme: there is no schedule to ask for. */ scheme?: true };
type Paper = { id: string; document_role: string | null; policy_type: string | null; product_name: string | null; insurer: string | null; policy_number: string | null; ends: string | null; others: boolean; text: string | null };

/** For each of `kinds` (nothing found for the person): the policies known only from such papers. */
export async function paperOnlyKinds(accountId: string, person: { id: string; name: string }, kinds: readonly string[], ended: ReadonlySet<string>, today: number): Promise<PaperOnly[]> {
  if (!kinds.length) return [];
  const NUMBER = (a: string) => `regexp_replace(lower(coalesce(${a}.policy_number,'')),'[^a-z0-9]','','g')`;
  const rows = (await query<Paper>(
    `SELECT p.id::text AS id,p.document_role,p.policy_type,p.product_name,p.insurer,p.policy_number,p.renewal_or_expiry_date::text AS ends,
            -- Any paper of the policy that could show its cover, read or not: the cards and gaps go by that one.
            EXISTS(SELECT 1 FROM policies o WHERE o.account_id=p.account_id AND o.id<>p.id AND ${activePredicate("o")} AND coalesce(o.document_role,'') NOT IN ('premium_receipt','annual_statement','renewal_statement','welcome_letter','insurer_letter','claim_decision','claim_receipt','claim_form','other')
              AND ((length(${NUMBER("p")})>=5 AND ${NUMBER("o")}=${NUMBER("p")}) OR lower(btrim(coalesce(o.product_name,'')))=lower(btrim(p.product_name)))) AS others,
            (SELECT string_agg(g.text,E'\n' ORDER BY g.page_number) FROM policy_pages g WHERE g.policy_id=p.id AND g.account_id=p.account_id AND g.page_number<=3) AS text
       FROM policies p
      WHERE p.account_id=$1 AND (p.document_role=ANY($3::text[]) OR p.document_role IS NULL) AND p.policy_type IS NOT NULL AND p.processing_status='ready' AND p.superseded_at IS NULL AND ${activePredicate("p")} AND ${trustedPolicyStatePredicate("p")}
        AND EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=$2 AND pm.source<>'scheme_reference_match')
      ORDER BY p.created_at DESC LIMIT 40`, [accountId, person.id, Object.keys(PAPERS)])).rows
    // A welcome letter that labels its policy number and holder is kept with no kind (lib/documents/fact-check.ts): its words say it.
    .flatMap((r) => (r.document_role ? [r] : r.text && !ITS_SCHEDULE.test(r.text) && WELCOME.test(r.text.replace(/\s+/g, " ")) ? [{ ...r, document_role: "welcome_letter" }] : []));
  const over = new Set(rows.filter((r) => ended.has(r.id) || NOT_HELD.test(r.text ?? "")).map((r) => normalizedIdentifier(r.policy_number)).filter(Boolean));
  // A letter in the household that says a policy of that number ended.
  const numbers = [...new Set(rows.map((r) => normalizedIdentifier(r.policy_number)).filter((n): n is string => !!n && n.length >= 5))];
  const letters = rows.length ? (await query<{ policy_number: string | null; insurer: string | null; text: string }>(
    `SELECT p.policy_number,p.insurer,g.text FROM policies p JOIN policy_pages g ON g.policy_id=p.id AND g.account_id=p.account_id AND g.page_number<=3
      WHERE p.account_id=$1 AND p.document_role IN ('insurer_letter','other') AND p.superseded_at IS NULL AND ${activePredicate("p")} AND (${NUMBER("p")}=ANY($2::text[]) OR length(${NUMBER("p")})<5) AND g.text ~* '(cancel|lapsed|surrender|terminat|ended|expired|matured|in force|to an end|no longer)'`, [accountId, numbers.map((n) => n.toLowerCase())])).rows : [];
  for (const r of rows) { const n = normalizedIdentifier(r.policy_number); if (n && letters.some((l) => normalizedIdentifier(l.policy_number) === n && maybeSameInsurer(l.insurer, r.insurer) && ENDED.test(l.text.replace(/\s+/g, " ")))) over.add(n); }
  // A letter, or a paper, with no number: one of the same insurer that says a policy ended may be about this one (Critic).
  const short = (n: string | null) => (normalizedIdentifier(n) ?? "").length < 5;
  const mayHaveEnded = (r: Paper) => letters.some((l) => (short(l.policy_number) || short(r.policy_number)) && maybeSameInsurer(l.insurer, r.insurer) && ENDED.test(l.text.replace(/\s+/g, " ")));
  const out = new Map<string, PaperOnly>();
  for (const r of rows) {
    // Its own name decides: an Integrated Shield Plan read with the type "MediShield Life" has a schedule (Critic).
    const scheme = SCHEME.test(r.product_name?.trim() || r.policy_type || "");
    const category = scheme ? "Hospitalisation" : plainKind(r.policy_type), number = normalizedIdentifier(r.policy_number), end = dayOf(r.ends);
    if (!category || !kinds.includes(category) || r.others || ended.has(r.id) || (number && over.has(number)) || (end != null && end < today) || !r.text || NOT_HELD.test(r.text) || ENDED.test(r.text.replace(/\s+/g, " ")) || allPast(r.text, today) || longPast(r.text, today) || mayHaveEnded(r)) continue;
    if (printsAnotherInsured([{ text: r.text }], person.name) || listsOthers(r.text, person.name)) continue;
    const title = lapseWarningTitle({ product_name: r.product_name ?? "", policy_name: null }) ?? (r.insurer?.trim() ? `a policy from ${insurerShortName(r.insurer)}` : "a policy"), key = `${category}|${number || title.toLowerCase()}`;
    const same = out.get(key);
    if (!same) out.set(key, { category, papers: [PAPERS[r.document_role!]], title, ...(scheme ? { scheme: true as const } : {}) });
    else if (!same.papers.includes(PAPERS[r.document_role!])) same.papers.push(PAPERS[r.document_role!]);
  }
  return [...out.values()];
}
