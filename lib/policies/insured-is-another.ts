import { nameWords } from "@/lib/family/name-words";

/** A document that insures one person whose name matches nobody in Family is kept with the person chosen at upload, since a
 * nickname, a married name or another spelling is common. Not when the document itself prints that chosen person in
 * another part: a helper's policy prints "Insured person: <helper>" and "Employer: <the one who uploaded it>". Its S$60,000
 * accident cover was then the employer's own, "Covered" on Home (TE2 round 161 #1, HIGH). Two people are printed, each
 * under their own label, so the insured is someone else and the household is asked who.
 *
 * Fails toward the upload choice: names that share a word, names in different scripts, a chosen person also printed as an
 * insured, or no such line leave it as it was. Pure; any insurer, any names. */
const OTHER_PART = /^(?:(?:name\s+of\s+)?(?:the\s+)?(?:employer|sponsor|policy\s*(?:holder|owner)|proposer|applicant|(?:premium\s+)?payer|payor|owner|nominee|beneficiary|contact\s+person|guardian|parent)(?:(?:'s)?\s+name)?)\s*(?:\([^)\n]{1,30}\))?\s*[:\t|]\s*(.+)$/iu;
const INSURED_PART = /\b(?:insured|assured|covered|employee|member|worker|helper|dependa[nt]\w*|spouse|child(?:ren)?|life)\b[^:\t|\n]{0,30}[:\t|]\s*(.+)$/iu;
type Member = { display_name: string; preferred_name?: string | null };

const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join(" ") === [...b].sort().join(" ");
const isMember = (printed: string, member: Member) => printed.split(/[\t|;,]|\s{3,}|\s+\(/).some((part) => same(nameWords(part), nameWords(member.display_name)));

/** Whether the document prints `member` in another part than the insured, whose printed name is plainly someone else's. */
export function insuredIsAnother(text: string, insuredName: string, member: Member | undefined): boolean {
  if (!member) return false;
  const insured = nameWords(insuredName), chosen = nameWords(member.display_name);
  if (insured.length < 2 || chosen.length < 2) return false;
  const latin = (w: string[]) => w.every((x) => /^[\p{Script=Latin}\p{M}'’-]+$/u.test(x));
  if (!latin(insured) || !latin(chosen) || insured.some((w) => chosen.includes(w) || nameWords(member.preferred_name).includes(w))) return false;
  const lines = text.normalize("NFKC").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const parts = lines.map((l) => ({ other: OTHER_PART.exec(l)?.[1], insured: INSURED_PART.exec(l)?.[1] }));
  if (parts.some((p) => !p.other && p.insured && isMember(p.insured, member))) return false;
  return parts.some((p) => !!p.other && isMember(p.other, member));
}
