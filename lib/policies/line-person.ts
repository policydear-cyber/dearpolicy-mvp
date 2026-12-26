/** Whose a printed line is when it opens with a name: "Arlo Renner - hospital and surgical bills: up to S$100,000 a year"
 * (TE2 round 197: Schedule said it "does not say whose" right under that line). The one of `names` the line begins with, whole
 * and followed by a dash, a colon, a table cell or "'s", when no other of them stands anywhere on the line; else null. A name
 * that only begins a longer one ("Arlo Renner Tan"), or stands on the line above, is not it. Pure. */
export function lineNames(line: string | null | undefined, names: readonly string[]): string | null {
  const text = (line ?? "").normalize("NFKC").trim();
  const own = [...new Set(names.map((n) => n.normalize("NFKC").trim()).filter((n) => /\p{L}\s+\p{L}/u.test(n)))];
  const pattern = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const first = own.filter((n) => new RegExp(String.raw`^${pattern(n)}(?:\s*[:|\t]|\s+[-\u2013\u2014]\s|\s*[\u2013\u2014]|['\u2019]s?\s)`, "iu").test(text));
  if (first.length !== 1) return null;
  return own.some((n) => n !== first[0] && new RegExp(String.raw`(?<![\p{L}])${pattern(n)}(?![\p{L}])`, "iu").test(text)) ? null : first[0];
}
