/** Whose a printed line is when it opens with a name: "Arlo Renner - hospital and surgical bills: up to S$100,000 a year"
 * (TE2 round 197: Schedule said it "does not say whose" right under that line). The one of `names` the line begins with, whole
 * and followed by a dash, a colon, a table cell or "'s"; else null. A name that only begins a longer one ("Arlo Renner Tan"), or
 * stands on the line above, is not it.
 *
 * The line must be about that person alone: no word for a relative, a group or a role ("Arlo Renner's spouse", "- each insured
 * person", "- beneficiary"), no other person's name or first name, and one amount only (Critic and TE2 on #1602). Pure. */
const NOT_ONLY_THEM = /\b(?:spouses?|wife|wives|husbands?|partners?|(?:grand|step)?child(?:ren)?|newborns?|bab(?:y|ies)|infants?|in-laws?|fianc[eé]e?s?|next\s+of\s+kin|kin|estates?|executors?|heirs?|grand(?:parents?|sons?|daughters?|mothers?|fathers?)|niece|nephew|uncle|aunt|cousins?|relatives?|kids?|sons?|daughters?|parents?|mother|father|siblings?|brothers?|sisters?|dependa?nts?|famil(?:y|ies)|members?|household|couples?|each|every|all|both|everyone|per\s+(?:insured|person|life)|persons?|people|shared?|jointly|joint|combined|beneficiar(?:y|ies)|nominees?|trustees?|payees?|policy\s*(?:holder|owner)s?|owners?|proposers?|payors?|payers?|employe[er]s?|life(?!\s+(?:insurance|cover|assurance|benefit|plan))|lives|helpers?|domestic|driver|agent|adviser|advisor|others?)\b/iu;
const AMOUNTS = /(?:\p{Sc}|\b(?:[A-Z]{3}|RM|Rp\.?)\s?)\s?\d[\d,]*(?:\.\d+)?|\b\d{1,3}(?:,\d{3})+(?:\.\d+)?|\b(?!(?:19|20)\d{2}\b)\d{4,}(?:\.\d+)?/gu;
export function lineNames(line: string | null | undefined, names: readonly string[]): string | null {
  const text = (line ?? "").normalize("NFKC").trim();
  if (text.includes("\n")) return null;
  const all = [...new Set(names.map((n) => n.normalize("NFKC").trim()).filter(Boolean))];
  const pattern = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const first = all.flatMap((n) => { const m = /\p{L}\s+\p{L}/u.test(n) ? new RegExp(String.raw`^${pattern(n)}(?:\s*[:|\t]|\s+[-\u2013\u2014]\s|\s*[\u2013\u2014]|['\u2019]s?\s)`, "iu").exec(text) : null; return m ? [{ n, rest: text.slice(m[0].length) }] : []; });
  if (first.length !== 1) return null;
  const { n: own, rest } = first[0], mine = new Set(own.toLowerCase().split(/\s+/));
  if (NOT_ONLY_THEM.test(rest) || /[/;&]/.test(rest.replace(/\p{L}\/\p{L}|\d\/\d/gu, "")) || (rest.match(AMOUNTS) ?? []).length > 1) return null;
  const said = new Set(rest.toLowerCase().split(/[^\p{L}]+/u));
  return all.some((n) => n !== own && n.toLowerCase().split(/\s+/).some((w) => w.length > 1 && !mine.has(w) && said.has(w))) ? null : own;
}
