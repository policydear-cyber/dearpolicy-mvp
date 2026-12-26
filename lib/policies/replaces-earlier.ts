/** A plan changed in the middle of its year (TE2 round 195): the new schedule prints the same policy number and the same end
 * date, other amounts and a later start. Two schedules like that could be two parts of one policy (a rider's own schedule, a
 * top-up), so neither was set aside, and the household's cover and premium were counted twice. Only the paper's own words
 * settle it: "This schedule replaces the one dated 1 February 2026." Pure. */
import { printedDates } from "@/lib/documents/evidence";
import { anyMoneyFigures } from "@/lib/format/currency";
import { policyNumberKey, printsPolicyNumber } from "@/lib/documents/messy";

const PAPER = String.raw`(?:policy\s+|benefits?\s+|insurance\s+|cover(?:age)?\s+)?(?:schedule|certificate)(?:\s+of\s+(?:insurance|benefits|cover))?`;
const DATE = String.raw`(?:\d{1,2}(?:st|nd|rd|th)?[\s/.-]+(?:\d{1,2}|[A-Za-z]{3,9}),?[\s/.-]+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})`;
const WHICH = String.raw`(?:the\s+one|(?:the|your|any|all|every)\s+(?:(?:previous|earlier|prior|preceding|last|former|existing)\s+)?(?:${PAPER}s?|ones?))`;
const START = String.raw`(?:^|[.;:!]\s+|\n\s*)(?:please\s+note(?:\s+that)?[\s:,]+)?`, STOP = String.raw`\s*(?:[.;!](?!\d)|\n\s*(?=\n|\p{Lu}|\d)|$)`;
const DATED = String.raw`\(?(?:dated|issued\s+on|of|effective(?:\s+from)?|starting(?:\s+on)?|from)\s+(?:the\s+)?(?<day>${DATE})\)?`;
/** The whole sentence, from its start to its stop: "… for the dental benefit only" or "if you accept" is not this. */
const SENTENCE = new RegExp(String.raw`${START}(?:this\s+(?:new\s+|revised\s+|updated\s+)?${PAPER}|(?<loose>this\s+document|it))\s+(?:now\s+)?(?:cancels\s+and\s+)?(?:replaces|supersedes)(?:\s+and\s+(?:replaces|supersedes|cancels))?\s+(?:${WHICH}|(?<bare>${PAPER}))`
  + String.raw`(?:\s+(?:previously\s+|earlier\s+)?(?:issued|sent)(?:\s+to\s+you)?)?(?:\s+(?:for|under)\s+(?:this|your|the\s+same)\s+policy)?(?:\s*,?\s*${DATED})?(?:\s*,?\s*(?:with\s+effect\s+from|as\s+from)\s+${DATE})?${STOP}`, "iu");
const TURNED = new RegExp(String.raw`${START}(?:the|your)\s+(?:(?:previous|earlier|prior|former)\s+)?${PAPER}\s+${DATED}\s+(?:is|has\s+been)\s+(?:now\s+)?(?:cancelled\s+and\s+)?(?:replaced|superseded)\s+by\s+this\s+(?:one|document|(?:new\s+)?${PAPER})${STOP}`, "iu");

/** What the paper says it replaces: a schedule of a printed day (`dated`, null when the day can't be read), or every earlier
 * one; null when it says nothing of the kind. */
export function saysItReplaces(text: string): { dated: string | null; all: boolean } | null {
  const said = (SENTENCE.exec(text) ?? TURNED.exec(text))?.groups;
  if (!said) return null;
  if (said.day) return { dated: printedDates(said.day)[0] ?? null, all: false };
  // "It replaces the previous one" and "replaces certificate" don't say what replaces what without a day.
  return said.loose || said.bare ? null : { dated: null, all: true };
}

export type SchedulePaper = { id: string; text: string; start: string | null; end: string | null; endorsement: boolean; product: string | null; benefits: { name: string; value: number }[] };
/** A stored benefit row: its printed name, its figure when one was worked out, and its printed line. */
export type StatedRow = { name: string; value: number | string | null; line: string | null };
/** The benefits a schedule gives an amount for. Many rows keep no figure of their own ("Hospital cash: S$200 a day" has no start
 * day): theirs is the first one their line prints (TE2 round 202). */
export const statedAmounts = (rows: readonly StatedRow[] | null | undefined): SchedulePaper["benefits"] => (rows ?? []).flatMap((r) => {
  const value = r.value != null ? Number(r.value) : anyMoneyFigures(r.line ?? "")[0]?.value;
  return value != null && Number.isFinite(value) ? [{ name: r.name, value }] : [];
});
const plain = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
const ADDED = /\b(?:riders?|top ?ups?|supplement(?:ary|al)?|add ?ons?|additional|booster|optional)\b/;
/** A rider's or top-up's own schedule carries the same words about its own earlier one, which may not be on file. So the new
 * schedule must be the same plan's: it gives an amount for every benefit that the older one does, and isn't called a rider or
 * top-up where the older one isn't. With no day named, a lower amount could still be a top-up's: both stay (Critic on #1590). */
function samePlan(newer: SchedulePaper, older: SchedulePaper, all: boolean): boolean {
  if (ADDED.test(plain(newer.product ?? "")) && !ADDED.test(plain(older.product ?? ""))) return false;
  const now = new Map<string, number>();
  for (const b of newer.benefits) now.set(plain(b.name), Math.max(b.value, now.get(plain(b.name)) ?? -Infinity));
  return older.benefits.length > 0 && older.benefits.every((b) => { const v = now.get(plain(b.name)); return v !== undefined && (!all || v >= b.value); });
}
/** Whether `newer` takes the place of `older`, two schedules of one policy that end on the same day: it starts later, says so
 * itself, names a day that the older one prints, when it names one, and is the same plan's. An endorsement is never the schedule that is meant. */
export function takesThePlaceOf(newer: SchedulePaper, older: SchedulePaper): boolean {
  if (older.endorsement || !newer.start || !older.start || newer.start <= older.start || !newer.end || newer.end !== older.end) return false;
  const said = saysItReplaces(newer.text);
  return !!said && (said.all || (!!said.dated && printedDates(older.text).includes(said.dated))) && samePlan(newer, older, said.all);
}

function sameName(a: string | null, b: string | null): boolean {
  const [short, long] = [plain(a ?? ""), plain(b ?? "")].sort((x, y) => x.length - y.length);
  if (!short) return true;
  return ` ${long} `.includes(` ${short} `) && !ADDED.test(` ${long} `.replace(` ${short} `, " "));
}
/** Whether two papers are of one policy: they print the same policy number as their own. A number that only stands on the other
 * paper is a mention: a life policy from another insurer that lists "Other policies you told us about: … FH-1101-1" set the
 * hospital plan FH-1101-1 aside (TE2 round 202). Two own numbers that differ are two policies, unless each paper prints both
 * (a policy and a certificate number, one read from each) and they aren't called two different things: one name missing, or
 * inside the other without a rider's word (Critic on #1590). */
export function onePolicy(a: { text: string; number: string | null; product: string | null }, b: { text: string; number: string | null; product: string | null }): boolean {
  if (a.number && b.number && policyNumberKey(a.number) !== policyNumberKey(b.number))
    return printsPolicyNumber(a.text, b.number) && printsPolicyNumber(b.text, a.number) && sameName(a.product, b.product);
  return (!!a.number && printsPolicyNumber(b.text, a.number)) || (!!b.number && printsPolicyNumber(a.text, b.number));
}
