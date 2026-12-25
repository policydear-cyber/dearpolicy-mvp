import { nameWords } from "@/lib/family/name-words";

/** A document that insures one person whose name matches nobody in Family is kept with the person chosen at upload, since a
 * nickname, a married name or another spelling is common. Not when the document itself prints that chosen person in
 * another part: a helper's policy prints "Insured person: <helper>" and "Employer: <the one who uploaded it>". Its S$60,000
 * accident cover was then the employer's own, "Covered" on Home (TE2 round 161 #1, HIGH). Two people are printed, each
 * under their own label, so the insured is someone else and the household is asked who.
 *
 * Fails toward the upload choice: names that share a word or are a letter or two apart, names in different scripts, an
 * insured printed as a pointer ("Same as policyholder"), one entry printing both names ("Teo Siew Lan @ Sarah Goh"), a
 * relationship row saying self, a chosen person also printed as an insured, or no such line leave it as it was (Critic on
 * #1490). Pure; any insurer, any names. */
const ROLE = String.raw`(?:employer|sponsor|policy\s*(?:holder|owner)|proposer|applicant|(?:premium\s+)?payer|payor|owner|nominee|beneficiary|contact\s+person|guardian|parent)`;
const HAS_ROLE = new RegExp(String.raw`\b${ROLE}\b`, "i"), OF_THE_INSURED = new RegExp(String.raw`(?:['’]s\s+|\(\s*)${ROLE}\b`, "i");
const INSURED = /\b(?:insured|assured|covered|employees?|members?|dependa[nt]\w*|spouse|child(?:ren)?|life|lives)\b/i;
/** Words of an insured "name" that point at someone else on the page. */
const POINTER = /\b(?:same|above|below|self|insured|assured|main|principal|person|policy\s*(?:holder|owner)|owner|employer|applicant|proposer|schedule|as\s+per)\b/i;
const SELF = /\brelation(?:ship)?\b[^:\t|\n]{0,40}(?:[:\t|]|\s{2,}|\n)\s*(?:self|same|(?:the\s+)?(?:policy\s*(?:holder|owner)|insured|applicant)\b)/i;
type Member = { display_name: string; preferred_name?: string | null };

const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join(" ") === [...b].sort().join(" ");
/** Two printings a slip apart: "Sarha" and "Sarah", "Gohh" and "Goh". */
function near(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 3 || Math.abs(a.length - b.length) > 2) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) row = row.reduce<number[]>((next, up, j) => [...next, j === 0 ? i : Math.min(up + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))], []);
  return row[b.length] <= (Math.min(a.length, b.length) >= 5 ? 2 : 1);
}
/** The page as "label" and "value" entries: one per cell, a label with its value on the next cell or line, and a second label
 * on the same line starting its own ("Insured person: <helper>  Employer: <chosen>"). */
function entries(text: string): { label: string; value: string }[] {
  const cells = text.normalize("NFKC").replace(new RegExp(String.raw`[ \t]+(?=(?:[\p{L}]+['’]s[ \t]+)?${ROLE}(?:[ \t]*\/[ \t]*${ROLE})?(?:[ \t]+name)?[ \t]*:)`, "giu"), "\n").split(/\n|\t|\||[ ]{2,}/).map((c) => c.trim()).filter(Boolean);
  return cells.flatMap((c, i) => {
    const at = c.indexOf(":");
    if (at > 0 && c.slice(at + 1).trim()) return [{ label: c.slice(0, at).trim(), value: c.slice(at + 1).trim() }];
    return c.length <= 60 && cells[i + 1] ? [{ label: c.replace(/:$/, "").trim(), value: cells[i + 1] }] : [];
  });
}

/** Whether the document prints `member` in another part than the insured, whose printed name is plainly someone else's. */
export function insuredIsAnother(text: string, insuredName: string, member: Member | undefined): boolean {
  if (!member || POINTER.test(insuredName) || SELF.test(text)) return false;
  const insured = nameWords(insuredName), chosen = nameWords(member.display_name), theirs = [...chosen, ...nameWords(member.preferred_name)];
  if (insured.length < 2 || chosen.length < 2) return false;
  const latin = (w: string[]) => w.every((x) => /^[\p{Script=Latin}\p{M}'’-]+$/u.test(x));
  if (!latin(insured) || !latin(chosen) || insured.some((w) => theirs.some((t) => t === w || near(t, w)))) return false;
  const holds = (value: string, name: string[]) => { const w = nameWords(value.replace(/[@()/,;]/g, " ")); return name.every((x) => w.includes(x)); };
  const isMember = (value: string) => value.split(/[;,]|\s+\(/).some((part) => same(nameWords(part.replace(/\S*\d\S*/g, " ")), chosen));
  const all = entries(text);
  if (all.some((e) => holds(e.value, insured) && holds(e.value, chosen))) return false;
  const part = (label: string) => (label.length > 60 ? null : HAS_ROLE.test(label) && (!INSURED.test(label) || OF_THE_INSURED.test(label)) ? "other" : INSURED.test(label) ? "insured" : null);
  if (all.some((e) => part(e.label) === "insured" && isMember(e.value))) return false;
  return all.some((e) => part(e.label) === "other" && isMember(e.value));
}
