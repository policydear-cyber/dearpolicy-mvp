import { REFERENCE_ROLES } from "@/lib/documents/intelligence";
import { NON_COVER_ROLES } from "@/lib/documents/messy";

/** Only a letter can be the cover letter of a policy pack: a claim decision, a bill, a screenshot or notes never is. */
const PACK_COVER_ROLES: ReadonlySet<string> = new Set(["insurer_letter"]);

/** A policy pack that opens with a cover letter is filed as a letter by its first pages, but its own benefit reading,
 * page by page, finds the people it insures and what they hold. Content first: it is called a policy document only when
 * that reading says it is personal proof AND printed a cover with its sum (`reading_policy`, from READING_POLICY_SQL);
 * the reading's word alone never renames a letter. Nothing here names an insurer, a product or a market. */
export function readAsPolicyDocument(p: { document_role: string | null; reading_policy?: boolean | null }) {
  return !!p.document_role && PACK_COVER_ROLES.has(p.document_role) && p.reading_policy === true;
}

/** The SQL for `reading_policy` on a policies row aliased `p`: the stored benefit reading (lib/benefit-table/service.ts
 * readDocument stores `{document: <Reading>, pages}`) says personal proof and has a cover with a sum insured. Strict JSON
 * paths with errors silenced, so a reading of another shape is false, never an error. Needs public.benefit_readings. */
export const READING_POLICY_SQL = `EXISTS(SELECT 1 FROM benefit_readings br WHERE br.policy_id=p.id AND br.account_id=p.account_id
  AND br.reading #>> '{document,document,kind}' = 'personal_proof'
  AND jsonb_path_exists(br.reading,'strict $.document.covers[*] ? (@.sumInsured.type() == "number" && @.sumInsured > 0)','{}',true))`;

/** Which filter a document sits under, in a household's terms, decided by what the document is. A general document about a
 * product (wording, summary, benefit guide, brochure, illustration, a blank claim form) is "Product info" even when
 * linked to someone (its card's "Applies to" line says who), unless its reading confirmed the household's own cover;
 * anything about their own cover or account (a schedule, a certificate, a receipt, a renewal, a letter, a file whose kind
 * is not known) is one of "Personal policies". */
export function isOwnDocument(p: { personal_coverage_confirmed: boolean; document_role: string | null }) {
  if (p.personal_coverage_confirmed) return true;
  // A welcome letter is a reference role for reading, but it is sent about the household's own policy.
  return !(p.document_role && p.document_role !== "welcome_letter" && REFERENCE_ROLES.has(p.document_role));
}

/** Which filter chip a document is counted under on Documents. An upload that could not be read (failed, or locked and
 * waiting for its password) is nobody's policy yet: what it is was never read, so it is counted only under All and
 * "Needs a look" until it is read, never as one of "Personal policies" (Test engineer new-household score, 15 Dec). */
export function documentFilter(p: Parameters<typeof isOwnDocument>[0] & { processing_status: string; application_paper?: boolean | null }): "personal" | "reference" | null {
  if (p.processing_status === "failed") return null;
  // An application whose cover has not started is nobody's policy yet: counted only under All (TE2 round 91 #2).
  if (p.application_paper) return null;
  // A clinic's or hospital's bill is nobody's policy either: "Policies 3" counted one (TE2 round 200 #2).
  if (p.document_role === "medical_bill") return null;
  return isOwnDocument(p) ? "personal" : "reference";
}

/** The card's badge, in the household's words and always agreeing with the filter the card sits under (isOwnDocument):
 * a general document says "Product info"; one of their own never does, whatever the reading's stored label. The words
 * say what the document is about (the insurer's product, not the household's own policy): "General wording" read as
 * jargon to a new household (Live tester everyday score, 15 Dec). */
export const PRODUCT_INFO = "Product info";
const GENERAL_LABELS = new Set(["Reference", "Contract wording", "Reference information", "Supporting document"]);
export function authorityLabel(policy: Parameters<typeof isOwnDocument>[0] & { document_authority_label: string | null; reading_policy?: boolean | null; linked_people: { source: string }[]; application_paper?: boolean | null; employer_plan?: boolean | null; group_policy_number?: string | null }, member = false): string {
  const label = ownerAuthorityLabel(policy);
  return member ? forMember(label) : label;
}
function ownerAuthorityLabel(policy: Parameters<typeof authorityLabel>[0]): string {
  if (!isOwnDocument(policy)) return PRODUCT_INFO;
  // Never "Linked to your cover" for an application: its cover has not started (TE2 round 91 #2).
  if (policy.application_paper) return COVER_NOT_STARTED;
  const label = readAsPolicyDocument(policy) ? null : policy.document_authority_label ?? (policy.personal_coverage_confirmed ? "Personal proof" : null);
  if (label === "Personal proof") return ownCoverKind(policy);
  if (label && !GENERAL_LABELS.has(label)) return plainAuthority(label) ?? label;
  return policy.linked_people.some((l) => l.source !== "scheme_reference_match") ? "Linked to your cover" : "Your document";
}

/** A household's own policy, as against product info. Not "Your own policy": the owner's card for a spouse's or a
 * parent's certificate read as the owner's own (new-household score round 13), and a member read it as theirs (round 9). */
export const PERSONAL_POLICY = "Personal policy";
/** An employer's scheme, as its own page prints it (lib/policies/employer-plan.ts): it stops with the job, so it is never
 * called a personal policy (TE2 round 156 #3). */
export const COVER_THROUGH_WORK = "Cover through work";
/** A school's, union's or association's scheme prints a group policy number and no employer: true of any group, and it is no
 * personal policy either (TE2 round 153, chat). */
export const GROUP_COVER = "Group cover";
export function ownCoverKind(p: { employer_plan?: boolean | null; group_policy_number?: string | null }): string {
  return p.employer_plan ? COVER_THROUGH_WORK : p.group_policy_number?.trim() ? GROUP_COVER : PERSONAL_POLICY;
}
export const COVER_NOT_STARTED = "Cover not started";
/** The Details panel shows the stored reading label; the household sees these words, not the internal ones (Live tester, 27 Nov). */
const PLAIN_AUTHORITY: Record<string, string> = {
  "Personal proof": PERSONAL_POLICY,
  "Personal amendment": "A change to your policy",
  "Current account record": "A statement or receipt from your insurer",
  "Contract wording": "Policy wording",
  "Reference information": "General information",
};
export function plainAuthority(label: unknown, member = false): string | null {
  if (typeof label !== "string" || !label) return null;
  const plain = PLAIN_AUTHORITY[label] ?? label;
  return member ? forMember(plain) : plain;
}

/** A household member reads the same cards, but the policies are mostly the owner's: "your" beside a policy
 * for the person Family calls "Household owner" says the member holds it (Test engineer round 9, 15 Dec). A
 * member sees the household's words instead; the owner's own words do not change. */
const MEMBER_WORDS: Record<string, string> = {
  "A change to your policy": "A change to a personal policy",
  "A statement or receipt from your insurer": "A statement or receipt from the insurer",
  "Linked to your cover": "Linked to the household's cover",
  "Your document": "Household document",
};
export function forMember(label: string): string {
  return MEMBER_WORDS[label] ?? label;
}

/** The kind a card names beside its badge, never the same words twice (Live tester, 27 Nov): "Policy wording · Product
 * info" says two things, so both stay; a kind equal to its badge is named once. */
export function cardKindLabel(kind: string, badge: string): string | null {
  return kind === badge ? null : kind;
}

/** A document's kind in a household's words, as Documents shows it; the stored role name is internal ("personal_schedule"). */
export function documentRoleLabel(role: string | null | undefined): string {
  if (role === "personal_schedule" || role === "schedule") return "Policy schedule";
  // A household calls the paper that says the next period's premium a renewal notice, never a "statement" (TE2 round 82 #5).
  if (role === "renewal_statement" || role === "renewal_notice") return "Renewal notice";
  // "Other" says nothing to a household (TE2 round 135 #4: a lapse notice read "Other · Linked to your cover"). It is the
  // reader's catch-all as well as a status notice's role (statusNoticeRole), so it is called a document, never a notice
  // (Critic on #1329: a form or a leaflet is not a notice).
  if (!role || role === "unknown" || role === "other") return "Document";
  if (role === "insurer_letter") return "Letter from the insurer";
  const t = role.replaceAll("_", " "); return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Home's "Whose documents" row: insurer and kind under the title, in Documents' words. The kind is left out when it is
 * unknown ("Document") or the title already says it ("Policy wording" over "Policy wording"), so no line repeats the one
 * above it (TE2 round 60 #4). */
export function unclaimedRowDetail(title: string, insurer: string | null, role: string | null | undefined): string {
  const kind = documentRoleLabel(role);
  const said = kind === "Document" || title.trim().toLowerCase().endsWith(kind.toLowerCase());
  return [insurer, said ? null : kind].filter(Boolean).join(" · ");
}

/** The notice after the household saves who a document applies to. A wording, brochure or summary is product
 * information, never proof of cover, so it "applies to" the people chosen; only the household's own document "covers"
 * them (TE2 PR 1099 LOW: "Policy wording covers Ethan Wong" overstated it). */
export function coverageSavedNotice(label: string, names: string[], policy: Parameters<typeof isOwnDocument>[0]): string {
  if (!names.length) return `Saved — ${label} is not linked to anyone.`;
  const who = names.length === 1 ? "that person" : "each of them";
  return isOwnDocument(policy)
    ? `Saved — ${label} covers ${names.join(", ")}. Its benefits will now be used in answers for ${who}.`
    : `Saved — ${label} now applies to ${names.join(", ")}. It will be used as product information in answers for ${who}.`;
}
