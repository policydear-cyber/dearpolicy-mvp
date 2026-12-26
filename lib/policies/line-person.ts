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
/** Each person's own amount where one line prints them side by side: "Hospital cash: Arlo Renner S$150 a day, Mabel Renner S$100 a day".
 * Coverage left the benefit off and Schedule said the line "does not say whose" (TE2 round 201). The whole line is the benefit's name,
 * then for each person their full name and one amount, and nothing else: every name is one of `names`, each once, all in one currency
 * and with one unit. Anything more on the line (a condition, a role, a third unnamed amount) and nothing is read. Pure. */
const EACH = /^(.+?)\s*[:\u2013\u2014-]?\s*((?:[A-Z]{1,3})?\p{Sc}|[A-Z]{3})\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(?:\s+((?:a|per|each|every)\s+(?:day|night|week|month|year|visit)|daily|weekly|monthly))?$/u;
export function lineAmounts(line: string | null | undefined, benefit: string, names: readonly string[]): { name: string; value: number; words: string }[] | null {
  const close = (t: string) => t.normalize("NFKC").replace(/\s+/g, " ").trim(), text = close(line ?? "").replace(/[.;]$/, ""), head = close(benefit);
  // A premium or an excess is what each of them pays, not a benefit.
  if ((line ?? "").trim().includes("\n") || !head || /\b(?:premiums?|excess|deductibles?|co-?\s?pay\w*|fees?|loans?)\b/iu.test(head) || text.slice(0, head.length).toLowerCase() !== head.toLowerCase()) return null;
  const rest = /^\s*[:\u2013\u2014-]\s+(.+)$/u.exec(text.slice(head.length))?.[1];
  const parts = rest?.split(/\s*(?:[,;]\s+(?:and\s+)?|\s+and\s+)/iu) ?? [];
  if (parts.length < 2) return null;
  const known = [...new Map(names.map(close).filter((n) => /\p{L}\s+\p{L}/u.test(n)).map((n) => [n.toLowerCase(), n])).values()];
  const each = parts.map((p) => { const m = EACH.exec(p), name = m ? known.find((n) => n.toLowerCase() === m[1].toLowerCase()) : null; return m && name ? { name, value: Number(m[3].replace(/,/g, "") + (m[4] ?? "")), words: p, sign: m[2], unit: (m[5] ?? "").toLowerCase() } : null; });
  if (each.some((e) => !e) || new Set(each.map((e) => e!.name)).size !== each.length || new Set(each.map((e) => `${e!.sign} ${e!.unit}`)).size !== 1) return null;
  return each.map((e) => ({ name: e!.name, value: e!.value, words: e!.words }));
}
