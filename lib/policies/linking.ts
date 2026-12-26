import { query } from "@/lib/db/client";
import type { ScopedDbClient } from "@/lib/db/authz-client";
const queryPool: ScopedDbClient["query"] = (text, params) => query(text, params);
import { activePredicate } from "@/lib/lifecycle/scopes";
import { lineCoverageCategory, nameAccentsConflict, nameAsWritten, normalizePersonName, samePrintedPerson } from "@/lib/insurance";
import type { PolicyExtraction } from "@/lib/ai/extract-policy";
import { normalizeCurrencyCode } from "@/lib/format/currency";
import { isExcluded, notExcludedClause } from "@/lib/policies/member-exclusions";
import { nameKey } from "@/lib/policies/name-dismissals";
import { nameOnPage } from "@/lib/benefit-table/lives";
import { PERSONAL_AUTHORITY_ROLES } from "@/lib/documents/intelligence";
import { loosePageOwner, policyNumberKey, type FiledPaper } from "@/lib/documents/loose-page";
import { NON_COVER_ROLES } from "@/lib/documents/messy";

/** The ISO code of a currency the document printed, or null. Unlike
 * normalizeCurrencyCode() on its own, a bare "$" or an unrecognised marker is
 * NOT turned into SGD: missing information stays missing. */
export function printedCurrencyCode(value: string | null | undefined): string | null {
  if (!value || !value.trim()) return null;
  const code = normalizeCurrencyCode(value, "");
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

export async function familyMembersForAccount(accountId: string) {
  const result = await query<{ id: string; display_name: string; preferred_name: string | null }>(`SELECT id,display_name,preferred_name FROM family_members WHERE account_id=$1 AND ${activePredicate()} ORDER BY created_at`,[accountId]);
  return result.rows;
}

type FamilyCandidate = { id: string; display_name: string; preferred_name?: string | null };
function memberNames(member: FamilyCandidate) {
  return [member.display_name, member.preferred_name].filter((n): n is string => !!n && !!n.trim());
}

import { generationOf, nameWords, onlyTheirWords, ownNamePart, sameWhenJoined } from "@/lib/family/name-words";
export { generationOf, onlyTheirWords };

/** The family's candidates for a printed name by main's rule (exact on the full or preferred name; else every word of one
 * of them printed), then -- #530, where the preferred name became required -- a lone candidate found only through their
 * preferred name is dropped when the printed name has a word that is none of theirs ("Alex Chen" for Alex Tan who goes by
 * Alex, "Mary Tan Ah Moi" for one who goes by Mary Tan). Never a match main did not make; two or more stay two or more. */
/** Where a patronymic name's joining word ("bin", "binti", "a/l", "s/o" and the like) stands, when it has name words
 * both before and after it ("Zhang Wei Bin" ends on a given name and joins nothing); otherwise -1. */
/** "bin" only when written lower-case ("Yusof bin Hassan"): a capitalised or all-capitals "Bin" may be a Chinese given
 * name ("Lee Bin Wei"; Critic on PR 1140). The others are joiners however they are written. */
const JOINER = /(?<![\p{L}])(?:bin(?![\p{L}])|(?:binti|binte|bte|bt|[sd]\s*\/\s*o|a\s*\/\s*[lp])(?![\p{L}]))/u;
const JOINER_ANY_CASE_WITH_BIN = /(?<![\p{L}])(?:bin|binti|binte|bte|bt|[sd]\s*\/\s*o|a\s*\/\s*[lp])(?![\p{L}])/iu;
const JOINER_ANY_CASE = /(?<![\p{L}])(?:binti|binte|bte|bt|[sd]\s*\/\s*o|a\s*\/\s*[lp])(?![\p{L}])/iu;
const joinerAt = (n: string) => {
  const found = [JOINER.exec(n), JOINER_ANY_CASE.exec(n)].filter((x): x is RegExpExecArray => !!x).sort((a, b) => a.index - b.index);
  const m = found[0];
  if (!m || m.index <= 0) return -1;
  return nameWords(n.slice(0, m.index)).length && nameWords(n.slice(m.index + m[0].length)).length ? m.index : -1;
};
/** The given name of a patronymic name, the words before its joining word ("Ahmad Faizal bin Rahman" -> "Ahmad Faizal"),
 * when it is two words or more; otherwise null. */
const givenPart = (n: string) => {
  const at = joinerAt(n);
  if (at < 0) return null;
  const words = nameWords(n.slice(0, at));
  return words.length >= 2 ? words.join(" ") : null;
};
/** The same person's name with or without its joining word or father's name (TE2 round 68 #2): "Yusof Hassan" is
 * "Yusof bin Hassan", and "Ahmad Faizal" is "Ahmad Faizal bin Rahman". A given name only stands for the whole name when the
 * other side prints no father's name at all: "Ahmad Faizal bin Ali" is never "Ahmad Faizal bin Rahman". Only ever a
 * partial match ("Bin" is also a Chinese given name; Critic on PR 1140), never one over a name printed as it is. */
export function sameNameWithoutJoiner(a: string, b: string): boolean {
  const fa = nameWords(a).join(" "), fb = nameWords(b).join(" ");
  if (!fa || !fb) return false;
  if (fa === fb) return (joinerAt(a) >= 0) !== (joinerAt(b) >= 0);
  const ga = givenPart(a), gb = givenPart(b);
  return (!!ga && joinerAt(b) < 0 && ga === fb) || (!!gb && joinerAt(a) < 0 && gb === fa);
}

/** A patronymic name's given part and father's part, around a joiner written in any case that joins name words on both
 * sides; otherwise null. */
const patronymicParts = (n: string) => {
  const m = JOINER_ANY_CASE_WITH_BIN.exec(n);
  if (!m || m.index <= 0) return null;
  const given = normalizePersonName(n.slice(0, m.index)).split(" ").filter(Boolean), father = normalizePersonName(n.slice(m.index + m[0].length)).split(" ").filter(Boolean);
  return given.length && father.length ? { given, father } : null;
};
/** Two patronymic names whose given and father's names are swapped are two people: "Hassan bin Yusof" is Yusof bin
 * Hassan's son, and "Muthu a/l Ravi" is not "Ravi a/l Muthu" (TE2 on PR 1143). A swap is a given name that shares no word
 * with the other's given name and is all inside the other's father's name, so a title before the given name ("Haji Yusof
 * bin Hassan", "Puan Siti Aminah binti Yusof") is never one (Critic on PR 1145). Word order is otherwise free ("Kai Wen
 * Ong" is "Ong Kai Wen"). */
const TITLES = new Set(["haji", "hajjah", "hj", "hjh", "encik", "en", "puan", "pn", "cik", "dato", "datuk", "datin", "tan", "sri", "tun", "tuan", "mr", "mrs", "ms", "miss", "mdm", "madam", "dr"]);
const untitled = (words: string[]) => words.filter((w) => !TITLES.has(w)).sort();
export function swappedPatronymic(a: string, b: string): boolean {
  const pa = patronymicParts(a), pb = patronymicParts(b);
  if (!pa || !pb) return false;
  const swapped = (x: { given: string[]; father: string[] }, y: { given: string[]; father: string[] }) =>
    !x.given.some((w) => y.given.includes(w)) && x.given.every((w) => y.father.includes(w));
  // Or each side's given name is the other's father's name, word for word without titles, even when both share a
  // "Muhammad" (TE2 on PR 1145: "Muhammad Hassan bin Muhammad Ali" is Muhammad Ali bin Muhammad Hassan's son).
  const same = (x: string[], y: string[]) => { const a = untitled(x), b = untitled(y); return a.length > 0 && a.join(" ") === b.join(" "); };
  const crossed = same(pa.given, pb.father) && same(pa.father, pb.given) && !same(pa.given, pb.given);
  return crossed || swapped(pa, pb) || swapped(pb, pa);
}

/** "O'Brien" and "OBrien", "D'Souza" and "DSouza": the short word before an apostrophe written onto the one after it. */
const apostropheClosed = (n: string) => n.replace(/(?<![\p{L}\p{M}])([odln])['\u2018\u2019`\u00b4]\s?(?=\p{L})/giu, "$1");

function candidates<T extends FamilyCandidate>(name: string, family0: T[]): { members: T[]; exact: boolean } {
  // A name that says it is somebody else's child, spouse or helper, or a company, is not that somebody: "B/O Mei Tan" was
  // linked to Mei Tan, and her baby's cover showed as hers. Unless a profile carries the printing itself.
  const asPrinted = family0.some((member) => memberNames(member).some((n) => normalizePersonName(n) === normalizePersonName(name)));
  const own = asPrinted ? name : ownNamePart(name);
  if (own !== name) return own ? { members: candidates(own, family0).members, exact: false } : { members: [], exact: false };
  // "John Smith Jr" is not the profile "John Smith", who may be the father: it was linked to him as a partial match, and
  // the son's cover showed under him. Unless a profile carries the printed name itself, only one with the same mark can
  // be this person ("Jnr" and "Junior" are "Jr"); with none, the household is asked.
  const generation = generationOf(name);
  if (generation && !asPrinted) {
    const same = family0.flatMap((member) => {
      const full = generationOf(member.display_name), short = generationOf(member.preferred_name) ?? generationOf(`${member.display_name} ${member.preferred_name ?? ""}`);
      // The full name's own mark decides: a "John Smith Sr" who goes by "Junior" is not "John Smith Jr".
      if ((full ?? short)?.mark !== generation.mark) return [];
      return [{ member, id: member.id, display_name: full?.without ?? member.display_name, preferred_name: null }];
    });
    const found = candidates(generation.without, same);
    return { members: found.members.map((one) => one.member), exact: found.exact };
  }
  // A household profile whose patronymic name has another given name than the printed one is never this person.
  // Nor is one whose name carries other accents on the same word ("Thư" is not "Thu" written with an accent of its own).
  // The name they go by counts too: someone who goes by "Hành" is not the "Hạnh" a document prints.
  const family = family0.filter((member) => !swappedPatronymic(name, member.display_name) && !nameAccentsConflict(name, member.display_name)
    && !(member.preferred_name && nameAccentsConflict(name, member.preferred_name)));
  const normalized = normalizePersonName(name);
  if (!normalized) return { members: [], exact: false };
  // A profile that also carries the name in another script ("Tan Wei Ling 陳慧玲") is still "TAN WEI LING" on a document
  // printed in Latin letters only: the words of a script the document does not use at all are set aside (Test engineer).
  const latin = (w: string) => /^[\p{Script=Latin}\p{M}\p{N}]+$/u.test(w);
  const printedWords = name.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean), printedLatin = printedWords.some(latin), printedOther = printedWords.some((w) => !latin(w));
  const inPrintedScripts = (n: string) => {
    const words = n.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean), kept = words.filter((w) => (latin(w) ? printedLatin : printedOther));
    return kept.length && kept.length < words.length ? kept.join(" ") : n;
  };
  let exact = family.filter((member) => memberNames(member).some((n) => normalizePersonName(n) === normalized || normalizePersonName(inPrintedScripts(n)) === normalized));
  // Two profiles that are the printed name once accents are off ("Thu Nguyen" and "Thư Nguyen"): the one written with the
  // printed name's own accents is the one printed (Critic). With none or several written so, they stay two.
  if (exact.length > 1) {
    const asWritten = nameAsWritten;
    const own = exact.filter((member) => memberNames(member).some((n) => asWritten(n) === asWritten(name)));
    if (own.length === 1) exact = own;
  }
  const printed = new Set(normalized.split(" "));
  const fitsIn = (set: Set<string>) => (n: string | null | undefined) => { const words = normalizePersonName(n ?? "").split(" ").filter((w) => w.length >= 2); return words.length > 0 && words.every((w) => set.has(w)); };
  const fits = fitsIn(printed);
  // A name printed as it is wins; only with none is the same name with or without "bin ..." looked for, as a partial match.
  // A patronymic name is first matched by its own given name: "Aiman Faizal bin Ahmad Faizal" is Aiman Faizal, not the father
  // whose name follows "bin" (Critic on PR 1140); only when no one fits that way is the whole printed name used.
  // Nor is a profile found only in the father's name ever this person: "Aiman bin Ahmad Faizal" is not the Ahmad Faizal of
  // a household that has not added Aiman, and "Ravi s/o Muthu Kumar" is not Muthu Kumar.
  const parts = patronymicParts(name);
  const theFather = (n: string) => {
    const words = normalizePersonName(n).split(" ").filter(Boolean);
    return !!parts && words.every((w) => parts.father.includes(w)) && untitled(parts.given).some((w) => !words.includes(w));
  };
  const fitting = (fit: (n: string | null | undefined) => boolean) => family.filter((member) => memberNames(member).some((n) => (fit(n) && !theFather(n)) || sameNameWithoutJoiner(name, n)));
  const at = joinerAt(name);
  const byGiven = at >= 0 ? fitting(fitsIn(new Set(normalizePersonName(name.slice(0, at)).split(" ")))) : [];
  let found = exact.length ? exact : byGiven.length ? byGiven : fitting(fits);
  // No one's full name fits: the same name with and without its apostrophe ("O'Brien, Sean" for Sean OBrien), a partial
  // match. Before the name they go by, which fits first ("Sean") and is then turned down for the word that is not theirs.
  if (!exact.length && !found.some((member) => fits(member.display_name))) {
    const closed = apostropheClosed(name), closedFits = fitsIn(new Set(normalizePersonName(closed).split(" ")));
    const same = family.filter((member) => { const own = apostropheClosed(member.display_name); return (closed !== name) !== (own !== member.display_name) && closedFits(own); });
    if (same.length) return { members: same, exact: false };
  }
  // A tie-breaker that never makes a match from nothing (Critic on PR 1143): when the whole printed name fits two or more
  // people and exactly one of them fits the words before a "bin", "binti", "a/l", "s/o" written in any case ("AIMAN FAIZAL
  // BIN AHMAD FAIZAL" fits the son and the father who goes by Ahmad), it is that one; the others are only named after it.
  if (!exact.length && found.length >= 2) {
    const joiner = JOINER_ANY_CASE_WITH_BIN.exec(name);
    // The joiner must join: a name word on both sides ("TAN WEI BIN" ends on a given name; Critic on PR 1143).
    const after = joiner ? normalizePersonName(name.slice(joiner.index + joiner[0].length)) : "";
    const before = joiner && joiner.index > 0 && after ? normalizePersonName(name.slice(0, joiner.index)) : "";
    if (before) {
      const one = found.filter((member) => memberNames(member).some(fitsIn(new Set(before.split(" ")))));
      if (one.length === 1) found = one;
    }
  }
  // Only when no one fits any other way: the one person whose full name is the printed name with a given name written as
  // one word or as its syllables ("Tan Weiling" for Tan Wei Ling). A partial match; two who fit are never guessed between.
  if (!found.length) {
    // With accents printed on both sides the letters must be the same letters: "Nguyễn Thịlân" is not Nguyễn Thị Lan.
    const letters = (n: string) => [...n.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "")].sort().join("");
    const accented = (n: string) => letters(n) !== [...normalizePersonName(n).replace(/\s+/g, "")].sort().join("");
    const joined = family.filter((member) => sameWhenJoined(name, member.display_name) && !(accented(name) && accented(member.display_name) && letters(name) !== letters(member.display_name)));
    return { members: joined, exact: false };
  }
  if (found.length !== 1) return { members: found, exact: exact.length > 0 };
  const only = found[0];
  const byFullName = exact.length ? normalizePersonName(only.display_name) === normalized : fits(only.display_name) || sameNameWithoutJoiner(name, only.display_name);
  return byFullName || onlyTheirWords(name, only) ? { members: found, exact: exact.length > 0 } : { members: [], exact: false };
}

/** Which family member a name printed on a document is.
 *
 * An exact (order-insensitive) match on the display or preferred name wins.
 * Otherwise a profile whose every name word appears in the printed name
 * matches -- "Mei Ling" is the profile for "Mei Ling Tan" -- but ONLY when
 * exactly one profile fits that way: two profiles that could both be the
 * printed person (two "Tan"s) is never guessed between. */
export function findFamilyMatchWithKind<T extends FamilyCandidate>(name: string, family: T[]): { member: T; kind: "exact" | "partial" } | null {
  const { members, exact } = candidates(name, family);
  return members.length === 1 ? { member: members[0], kind: exact ? "exact" : "partial" } : null;
}
/** Everyone in the family a printed name could be, by the same rule as findFamilyMatchWithKind: every exact match, or
 * when none, every profile whose name words all appear in the printed name. Two or more means the name alone cannot
 * tell them apart; `exact` says they all carry the printed name itself (true namesakes), rather than each fitting part of
 * it ("Wei Jie" and "Wei" for "Tan Wei Jie"). The caller decides by the household's own records, never by guessing. */
export function familyNameCandidates<T extends FamilyCandidate>(name: string, family: T[]): { members: T[]; exact: boolean } {
  return candidates(name, family);
}
/** Every printed name is, word for word, one member of the family other than `memberId`: never on part of a name, a name
 * two members share, or no name at all. */
export function allNameOthers(names: string[], family: FamilyCandidate[], memberId: string | null | undefined): boolean {
  const found = names.map((name) => findFamilyMatchWithKind(name, family));
  return found.length > 0 && found.every((m) => m?.kind === "exact" && m.member.id !== memberId);
}
export function findFamilyMatch<T extends FamilyCandidate>(name: string, family: T[]): T | null {
  return findFamilyMatchWithKind(name, family)?.member ?? null;
}

/** Whether a printed name holds this member's whole name and yet is somebody else's: their child, spouse, helper or company
 * ("B/O Mei Tan"), or a son printed with his father's name ("Aiman bin Ahmad Faizal"). The person chosen at upload is then
 * the one mentioned, not the insured, so the choice does not link them. A "Jr" alone says nothing here: a household may
 * keep John Smith Jr as "John Smith". */
export function namedOnlyThrough(printedName: string, member: FamilyCandidate | undefined): boolean {
  if (!member) return false;
  const plain = (n: string) => generationOf(n)?.without ?? n, words = (n: string) => normalizePersonName(n).split(" ").filter(Boolean);
  const name = plain(printedName), own = plain(member.display_name), printed = words(name), whole = words(own);
  return whole.length > 0 && whole.every((w) => printed.includes(w)) && !candidates(name, [{ ...member, display_name: own, preferred_name: null }]).members.length;
}

async function resolveTargetPolicyId(accountId: string, sourcePolicyId: string, policyNumber?: string | null, query: ScopedDbClient["query"] = queryPool) {
  if (!policyNumber) return sourcePolicyId;
  const result = await query<{ id: string }>(
    `SELECT id FROM policies WHERE account_id=$1 AND policy_number=$2 AND id<>$3 AND ${activePredicate()}
       AND document_role IN ('personal_schedule','certificate','endorsement','policy_wording','rider','renewal_statement','annual_statement')
     ORDER BY personal_coverage_confirmed DESC,document_authority DESC,created_at DESC LIMIT 1`,
    [accountId, policyNumber, sourcePolicyId],
  );
  return result.rows[0]?.id ?? sourcePolicyId;
}

/** Two documents' policy numbers are the same number (letters and digits only, case-insensitive; at least 5). */
const SAME_POLICY_NUMBER = (a: string, b: string) =>
  `(length(regexp_replace(coalesce(${a}.policy_number,''),'[^A-Za-z0-9]','','g'))>=5 AND upper(regexp_replace(${a}.policy_number,'[^A-Za-z0-9]','','g'))=upper(regexp_replace(coalesce(${b}.policy_number,''),'[^A-Za-z0-9]','','g')))`;

export async function linkRelatedReferenceDocuments(accountId: string, policyId: string, groupPolicyNumber?: string | null) {
  // A person the household removed from a document is never matched back onto it.
  const toRef = await notExcludedClause("$1", "ref.id", "pm.family_member_id");
  const toCurrent = await notExcludedClause("$1", "current.id", "pm.family_member_id");
  // Match reference material conservatively: same group-policy number is strongest; exact insurer + product name is the fallback.
  const toRefs = await query<SchemeLink>(
    `SELECT DISTINCT ON (ref.id,pm.family_member_id) ref.id AS policy_id,pm.family_member_id,
            CASE WHEN current.group_policy_number IS NOT NULL AND current.group_policy_number=ref.group_policy_number THEN 0.95 ELSE 0.82 END AS confidence
       FROM policies current
       JOIN policy_members pm ON pm.policy_id=current.id AND pm.account_id=current.account_id
       JOIN policies ref ON ref.account_id=current.account_id AND ref.id<>current.id AND ${activePredicate("ref")}
      WHERE current.account_id=$1 AND current.id=$2 AND ${activePredicate("current")} AND ref.personal_coverage_confirmed=false
        -- Round 7 (port): a premium receipt names whoever paid; its payer is not who another document of the product covers.
        AND coalesce(current.document_role,'')<>'premium_receipt'
        AND (
          (current.group_policy_number IS NOT NULL AND current.group_policy_number=ref.group_policy_number) OR
          (current.insurer IS NOT NULL AND ref.insurer IS NOT NULL AND lower(current.insurer)=lower(ref.insurer)
           AND current.product_name IS NOT NULL AND ref.product_name IS NOT NULL AND lower(current.product_name)=lower(ref.product_name)) OR
          -- Round 8b: the same policy number (letters and digits only) and product -- an endorsement names the policy it
          -- amends, while the insurer's name is read differently from page to page ("... Pte. Ltd." or not).
          (${SAME_POLICY_NUMBER("current", "ref")} AND current.product_name IS NOT NULL AND ref.product_name IS NOT NULL AND lower(current.product_name)=lower(ref.product_name))
        )${toRef}
      -- Round 10: one row per (document, person) even when several documents match
      -- (a schedule and its photo, last year's schedule); Postgres refuses a second.
      ORDER BY ref.id,pm.family_member_id,(current.group_policy_number IS NOT NULL AND current.group_policy_number=ref.group_policy_number) DESC`,
    [accountId, policyId],
  );
  const fromPersonal = await query<SchemeLink>(
    `SELECT DISTINCT ON (pm.family_member_id) current.id AS policy_id,pm.family_member_id,
            CASE WHEN current.group_policy_number IS NOT NULL AND current.group_policy_number=personal.group_policy_number THEN 0.95 ELSE 0.82 END AS confidence
       FROM policies current
       JOIN policies personal ON personal.account_id=current.account_id AND personal.id<>current.id AND personal.personal_coverage_confirmed=true AND ${activePredicate("personal")}
       JOIN policy_members pm ON pm.policy_id=personal.id AND pm.account_id=personal.account_id
      WHERE current.account_id=$1 AND current.id=$2 AND ${activePredicate("current")} AND current.personal_coverage_confirmed=false
        AND (
          (current.group_policy_number IS NOT NULL AND current.group_policy_number=personal.group_policy_number) OR
          (current.insurer IS NOT NULL AND personal.insurer IS NOT NULL AND lower(current.insurer)=lower(personal.insurer)
           AND current.product_name IS NOT NULL AND personal.product_name IS NOT NULL AND lower(current.product_name)=lower(personal.product_name)) OR
          (${SAME_POLICY_NUMBER("current", "personal")} AND current.product_name IS NOT NULL AND personal.product_name IS NOT NULL AND lower(current.product_name)=lower(personal.product_name))
        )${toCurrent}
      ORDER BY pm.family_member_id,(current.group_policy_number IS NOT NULL AND current.group_policy_number=personal.group_policy_number) DESC`,
    [accountId, policyId],
  );
  const candidates = [...toRefs.rows, ...fromPersonal.rows];
  if (!candidates.length) return;
  const keep = await schemeLinksForTheirOwnDocuments(accountId, candidates);
  if (!keep.length) return;
  await query(
    `INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence)
     SELECT x.policy_id,x.family_member_id,$1,'scheme_reference_match',x.confidence
       FROM unnest($2::uuid[],$3::uuid[],$4::numeric[]) AS x(policy_id,family_member_id,confidence)
     ON CONFLICT(policy_id,family_member_id) DO UPDATE SET source='scheme_reference_match',confidence=EXCLUDED.confidence
       -- Reference material (a wording, summary, guide, rider paper, brochure or illustration) uploaded for a person, or
       -- naming them, becomes the wording for their plan, never their own cover; the household's tick stays theirs. Any
       -- other paper (a notice, letter, receipt) keeps the person it was uploaded for or names (TE2 on #1338: a lapse notice
       -- became a plan match, so Home never said it had lapsed; Critic on #1340: wording is still never proof of cover).
       WHERE policy_members.source='scheme_reference_match'
          OR (policy_members.source<>'user_declared' AND EXISTS(SELECT 1 FROM policies rp WHERE rp.id=policy_members.policy_id
              AND rp.account_id=policy_members.account_id AND rp.document_role = ANY($5::text[]) AND ${activePredicate("rp")}))`,
    [accountId, keep.map((k) => k.policy_id), keep.map((k) => k.family_member_id), keep.map((k) => Number(k.confidence)), [...PLAN_MATCH_ROLES]],
  );
}

const PAID_ROLES = ["premium_receipt", "renewal_statement", "annual_statement", "claim_receipt"];
/** Marks a match made by this rule, so it alone is looked at again: a figure no other match has or had (a plan match has 0.95 or
 * 0.82). */
const LOOSE_PAGE_CONFIDENCE = 0.87;
/** The household has said whose this page is: a match this rule made to anyone else goes. Matches to a plan's wording stay.
 * `run` is the caller's own transaction, when it has one. */
export async function dropLoosePageMatches(accountId: string, policyId: string, keep: string[], run: (sql: string, params: unknown[]) => Promise<unknown> = query): Promise<void> {
  await run(`DELETE FROM policy_members WHERE policy_id=$1 AND account_id=$2 AND source='scheme_reference_match' AND confidence=${LOOSE_PAGE_CONFIDENCE} AND NOT (family_member_id=ANY($3::uuid[]))`, [policyId, accountId, keep]);
}
/** A page uploaded on its own is filed with the person whose schedule it completes (lib/documents/loose-page.ts), whichever of
 * the two was read first. A plan match only: what it prints is their plan's wording, never cover of its own. A page that
 * anyone is already linked to, or that names someone, is left as it is. A match this rule made is taken back once another
 * member's schedule of that number is read: the page could then be either's. */
export async function linkLoosePages(accountId: string, policyId: string): Promise<number> {
  const rows = (await query<{ id: string; policy_number: string | null; product_name: string | null; insurer: string | null; document_role: string | null; confirmed: boolean; members: string[]; named: boolean }>(
    `SELECT p.id::text,p.policy_number,p.product_name,p.insurer,p.document_role,p.personal_coverage_confirmed AS confirmed,
            ARRAY(SELECT pm.family_member_id::text FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.source<>'scheme_reference_match') AS members,
            EXISTS(SELECT 1 FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id)
              OR EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND NOT (pm.source='scheme_reference_match' AND pm.confidence=${LOOSE_PAGE_CONFIDENCE})) AS named
       FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.policy_number IS NOT NULL`, [accountId])).rows;
  const number = policyNumberKey(rows.find((r) => r.id === policyId)?.policy_number ?? null);
  const same = number ? rows.filter((r) => policyNumberKey(r.policy_number) === number) : [];
  const loose = same.filter((r) => !r.confirmed && !r.named && !PAID_ROLES.includes(r.document_role ?? "") && !NON_COVER_ROLES.has(r.document_role ?? "") && (r.id === policyId || same.some((s) => s.id === policyId && s.confirmed)));
  if (!loose.length || !same.some((r) => r.confirmed)) return 0;
  const pages = (await query<{ policy_id: string; text: string }>(`SELECT policy_id::text,text FROM policy_pages WHERE account_id=$1 AND policy_id=ANY($2::uuid[]) ORDER BY policy_id,page_number`, [accountId, same.map((r) => r.id)])).rows;
  const paper = (r: (typeof rows)[number]): FiledPaper => ({ id: r.id, policyNumber: r.policy_number, productName: r.product_name, insurer: r.insurer, memberIds: r.members, pages: pages.filter((p) => p.policy_id === r.id).map((p) => String(p.text ?? "")) });
  let linked = 0;
  for (const r of loose) {
    const owner = loosePageOwner(paper(r), same.filter((s) => s.confirmed).map(paper));
    await query(`DELETE FROM policy_members WHERE policy_id=$1 AND account_id=$2 AND source='scheme_reference_match' AND confidence=${LOOSE_PAGE_CONFIDENCE} AND family_member_id::text IS DISTINCT FROM $3::text`, [r.id, accountId, owner]);
    if (!owner || await isExcluded(accountId, r.id, owner) || !(await schemeLinksForTheirOwnDocuments(accountId, [{ policy_id: r.id, family_member_id: owner, confidence: LOOSE_PAGE_CONFIDENCE }])).length) continue;
    await query(`INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'scheme_reference_match',${LOOSE_PAGE_CONFIDENCE}) ON CONFLICT(policy_id,family_member_id) DO NOTHING`, [r.id, owner, accountId]);
    linked++;
  }
  return linked;
}

/** Reference material: matched to a person by plan, it is the wording for their plan, whatever link it had before. */
const PLAN_MATCH_ROLES = new Set(["policy_wording", "product_summary", "benefit_guide", "benefit_summary", "rider", "brochure", "policy_illustration"]);

type SchemeLink = { policy_id: string; family_member_id: string; confidence: string | number };

/** The matched links that do not put a person on someone else's own document (TE main journeys 11 Nov, defect 2). A
 * document of the same product is reference material for a person only where its pages do not show it is another
 * member's: no document names another household member without also naming this person, and a personal document
 * (schedule, certificate, endorsement, statement or receipt) names no other household member at all, so one member's
 * schedule is never another member's cover because they hold the same plan. Only household members' names count: an
 * employer policyholder, "As per schedule" or "Self" names no one (Critic #424). */
async function schemeLinksForTheirOwnDocuments(accountId: string, links: SchemeLink[]): Promise<SchemeLink[]> {
  const ids = [...new Set(links.map((l) => l.policy_id))];
  const [docs, pages, family] = await Promise.all([
    query<{ id: string; document_role: string | null }>(`SELECT id,document_role FROM policies WHERE account_id=$1 AND id=ANY($2::uuid[]) AND ${activePredicate()}`, [accountId, ids]),
    query<{ policy_id: string; text: string }>(`SELECT policy_id,text FROM policy_pages WHERE account_id=$1 AND policy_id=ANY($2::uuid[])`, [accountId, ids]),
    familyMembersForAccount(accountId),
  ]);
  const role = new Map(docs.rows.map((d) => [d.id, d.document_role ?? ""]));
  const textOf = new Map<string, string[]>();
  for (const p of pages.rows) textOf.set(p.policy_id, [...(textOf.get(p.policy_id) ?? []), String(p.text ?? "")]);
  const names = (id: string) => memberNames(family.find((m) => m.id === id) ?? { id, display_name: "" });
  const printed = (docId: string, memberId: string) => names(memberId).some((n) => (textOf.get(docId) ?? []).some((t) => nameOnPage(n, t)));
  return links.filter((l) => {
    const others = family.filter((m) => m.id !== l.family_member_id);
    const otherNamed = others.some((m) => printed(l.policy_id, m.id));
    if (otherNamed && !printed(l.policy_id, l.family_member_id)) return false;
    // A personal document naming another member is theirs, even where it also names this one (a policyholder).
    return !(otherNamed && PERSONAL_AUTHORITY_ROLES.has(role.get(l.policy_id) ?? ""));
  });
}

/** Printed names on a document that the household matched to someone by hand (their link is user_declared), by
 * name key: a re-read matches each to the same person again instead of dropping their cover. */
export async function householdNameMatches(accountId: string, policyId: string): Promise<Map<string, string>> {
  const rows = (await query<{ detected_name: string; member: string }>(
    `SELECT pdp.detected_name, pdp.matched_family_member_id::text AS member FROM policy_detected_people pdp
       JOIN policy_members pm ON pm.policy_id=pdp.policy_id AND pm.account_id=pdp.account_id AND pm.family_member_id=pdp.matched_family_member_id AND pm.source='user_declared'
      WHERE pdp.policy_id=$1 AND pdp.account_id=$2`, [policyId, accountId])).rows;
  return new Map(rows.map((r) => [nameKey(r.detected_name), r.member]));
}

/** The family member the household matched this printed name to by hand, if any. It wins over the automatic match. */
export function preferHouseholdMatch<T extends { id: string }>(printedName: string, handMatches: Map<string, string>, family: T[]): T | undefined {
  const id = handMatches.get(nameKey(printedName));
  return id ? family.find((member) => member.id === id) : undefined;
}

export async function syncInsuredPersonToMember(args: { accountId:string; sourcePolicyId:string; familyMemberId:string; detectedName:string; extraction:PolicyExtraction;
  /** How the person was linked: a name match (default, 0.95), or the member the
   * uploader chose for a document naming one person no profile matched. */
  link?: { source: "ai_name_match" | "upload_hint" | "user_declared"; confidence: number };
  /** The household itself is linking this person, so a remembered removal does not apply. */
  householdChoice?: boolean;
  /** Other printed names on the document that are this same person. This call replaces the person's rows for the
   * document, so every name that is theirs is rebuilt together (moveDetectedName, when one of two names moves away). */
  alsoNames?: string[];
  /** Run inside the caller's transaction (moveDetectedName), so a failed link leaves nothing half-moved. */
  db?: ScopedDbClient; }) {
  const query = args.db ? args.db.query : queryPool;
  // The person a printed name is, among those the reading lists: the one written the same, else the one that is the same
  // name with no accent of its own against it. Two who differ only by an accent ("Thu", "Thư") each keep their own cover;
  // picked by the accent-free name alone, the second took the first one's amount (Test engineer on #1372).
  const listed = (name: string) => args.extraction.insuredPeople.find((p) => nameAsWritten(p.name) === nameAsWritten(name)) ?? args.extraction.insuredPeople.find((p) => samePrintedPerson(p.name, name));
  // Whose payment a payment line is: the listed person written the same; else the ONE listed person it fits. A name
  // printed without accents that fits two listed people ("NGUYEN THI THU" beside Thu and Thư) is nobody's on its own:
  // it was written to both (Test engineer on #1372).
  const paidFor = (name: string) => {
    const same = args.extraction.insuredPeople.find((p) => nameAsWritten(p.name) === nameAsWritten(name));
    if (same) return same;
    const fits = args.extraction.insuredPeople.filter((p) => samePrintedPerson(p.name, name));
    return fits.length === 1 ? fits[0] : undefined;
  };
  // One entry per printed name, as before when there is one name (a reading that lists a name twice is read once).
  const people = [...new Set([args.detectedName, ...(args.alsoNames ?? [])].map(listed))].filter((p): p is NonNullable<typeof p> => !!p);
  const person = listed(args.detectedName) ?? (args.alsoNames?.length ? people[0] : undefined);
  if (!person) return;
  // The household removed this person from this document: a re-read does not put them back.
  if (!args.householdChoice && args.link?.source !== "user_declared" && await isExcluded(args.accountId, args.sourcePolicyId, args.familyMemberId)) return;
  const link = args.link ?? { source: "ai_name_match" as const, confidence: 0.95 };
  await query(`INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(policy_id,family_member_id) DO UPDATE SET
      -- The household's own link (user_declared) stays theirs when a re-read matches the same person by name.
      source=CASE WHEN policy_members.source='user_declared' THEN policy_members.source ELSE EXCLUDED.source END,
      confidence=CASE WHEN policy_members.source='user_declared' THEN policy_members.confidence ELSE EXCLUDED.confidence END`,[args.sourcePolicyId,args.familyMemberId,args.accountId,link.source,link.confidence]);
  await query(`UPDATE policy_detected_people SET matched_family_member_id=$1,confidence=$5 WHERE account_id=$2 AND policy_id=$3 AND detected_name=$4`,[args.familyMemberId,args.accountId,args.sourcePolicyId,args.detectedName,link.confidence]);
  await query(`DELETE FROM policy_coverages WHERE account_id=$1 AND policy_id=$2 AND family_member_id=$3`,[args.accountId,args.sourcePolicyId,args.familyMemberId]);
  await query(`DELETE FROM premium_records WHERE account_id=$1 AND source_document_id=$2 AND family_member_id=$3`,[args.accountId,args.sourcePolicyId,args.familyMemberId]);

  if (args.extraction.personalCoverageConfirmed) {
    for (const coverage of people.flatMap((p) => p.coverages)) {
      const category=lineCoverageCategory(coverage.category||coverage.productName||"Other",coverage.notes,coverage.evidenceText);
      const verified=Boolean(coverage.sourcePage && coverage.evidenceText && coverage.evidenceVerified);
      await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,notes,source_page,authority,confirmed,evidence_text,evidence_verified)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'personal_document',$10,$11,$12)`,[
        args.accountId,args.sourcePolicyId,args.familyMemberId,category,coverage.amount,
        // Missing information stays missing: a coverage whose document does
        // not state a currency is stored WITHOUT one, never defaulted to SGD.
        printedCurrencyCode(coverage.currency),coverage.productName,
        [coverage.productName,coverage.notes].filter(Boolean).join(" · ")||null,coverage.sourcePage,verified,coverage.evidenceText,verified,
      ]);
    }
  }

  for (const payment of args.extraction.paymentRecords.filter((p)=>p.amount!=null)) {
    if (!payment.insuredPersonName || !people.some((p)=>paidFor(payment.insuredPersonName!)===p)) continue;
    const targetPolicyId=await resolveTargetPolicyId(args.accountId,args.sourcePolicyId,payment.policyNumber??args.extraction.policyNumber,query);
    await query(`INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,payment_date,period_start,period_end,source_document_id,source_page,notes)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,[
      args.accountId,targetPolicyId,args.familyMemberId,payment.insurer??args.extraction.insurer,payment.productName??args.extraction.productName,payment.policyNumber??args.extraction.policyNumber,
      payment.amount,printedCurrencyCode(payment.currency),payment.frequency,payment.paymentDate||null,payment.periodStart||null,payment.periodEnd||null,args.sourcePolicyId,payment.sourcePage,payment.notes,
    ]);
  }
}
