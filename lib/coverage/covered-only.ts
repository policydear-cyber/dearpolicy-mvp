/** A schedule or certificate sometimes prints that some people, or everyone on it, are covered only at certain times: "Children
 * studying overseas are covered only while travelling to and from home.", "Cover ends when your student visa ends." Home said
 * Covered on the child's card and nothing of it (TE2 round 189 #2). The card repeats the document's own sentence, once, on the
 * first kind of cover that policy has. It never changes Covered and never decides whom it fits: "children studying overseas" is
 * said to any child, who knows if they are. Read strictly: a whole sentence in a closed shape, or nothing. Pure. */

/** PostgreSQL pattern (~*) on policy_pages.text. */
export const ONLY_SQL = String.raw`\monly[[:space:]]+(while|when|during|if)\M|\mcover(age)?[[:space:]]+(ends|stops|ceases)[[:space:]]+(when|if|on[[:space:]]+the[[:space:]]+day)\M`;

const KINDS = [["children|(?:a\\s+|any\\s+|your\\s+)?child", /^(?:child|son|daughter)$/i], ["spouses?|(?:a\\s+|your\\s+)?spouse", /^(?:spouse|husband|wife|partner)$/i], ["parents?|(?:your\\s+)?parents", /^(?:parent|mother|father)$/i]] as const;
const EVERYONE = String.raw`you|(?:the\s+|all\s+|each\s+)?insured\s+(?:persons?|members?)|(?:the\s+|all\s+)?members?|(?:the\s+)?life\s+assured`;
/** "studying overseas", "aged under 18", "who live abroad": which of them, as printed. */
const WHICH = String.raw`(?:\s+(?:studying|living|working|aged|under|over|who|on)\b[^.;:]{2,60}?)?`;
/** One plain condition. A second clause may take it back or add another. */
const TAIL = String.raw`(?:(?!\b(?:but|unless|except|however|provided|benefits?|riders?|section|S?\$|(?:tell|told|notify|notified|inform|informed|let|report|reported)\s+(?:us|it|to\s+us))\b)[^.;:]){4,110}`;
const ONLY = String.raw`(?:(?:are|is|will\s+be)\s+(?:only\s+covered|covered\s+only)|(?:are|is|will\s+be)\s+covered\s+under\s+this\s+(?:policy|plan)\s+only)\s+(?:while|when|during|if)\s+${TAIL}`;
const WHOLE = [String.raw`(?:${EVERYONE})\s+${ONLY}`, String.raw`(?:(?:the|this|your)\s+)?(?:cover(?:age)?|policy|plan)\s+(?:applies\s+only|only\s+applies|is\s+(?:valid|in\s+force)\s+only)\s+(?:while|when|during|if)\s+${TAIL}`,
  // Something of the person's own ends it. Not the ordinary end of any policy, nor what they did.
  String.raw`(?:(?:the|this|your)\s+)?cover(?:age)?\s+(?:ends|stops|ceases)\s+(?:when|if|on\s+the\s+day)\s+(?:your|the\s+insured\s+person['’]s|a\s+child['’]s)\s+(?!(?:\w+\s+)?(?:policy\b|plan\b|cover|premium|benefit|claim|age\b))${TAIL}\s+(?:ends|expires|stops|is\s+cancelled|runs\s+out)`,
  String.raw`(?:(?:the|this|your)\s+)?cover(?:age)?\s+(?:ends|stops|ceases)\s+(?:when|if)\s+you\s+(?:leave|move|stop|no\s+longer)\s+${TAIL}`];
const whole = (b: string) => new RegExp(`^${b}$`, "i");
/** A document with a rider, or a part of it that names its own cover, may mean only that. */
const PART = /^(?:(?:section|part|rider|benefit)\s+[\dA-Z]|.{0,40}\briders?\b.{0,20}$|optional\b)/i;

/** What holds for any policy: "only while this policy is in force", "when you stop paying premiums". */
const ORDINARY = /\b(?:(?:policy|plan|cover(?:age)?|certificate)\s+(?:is|remains|stays|continues)\b|in\s+force\b(?!\s+only)|premiums?\b|pay(?:s|ing|ment)?\b)/i;
/** The title of one benefit's own part ("Hospital Cash", "Personal accident cover"): what stands under it is about that benefit. */
const BENEFIT_TITLE = /\b(?:dental|hospital\w*|cash|accident\w*|death|disab\w*|illness\w*|outpatient|medical|maternity|optical|vision|surg\w*|treatment|baggage|luggage|cancellation|liability|contents|personal\s+belongings|evacuation|income)\b/i;
const isTitle = (l: string) => /^[A-Z]/.test(l) && !/[.,;:!?]$/.test(l) && !/[\d:\t]/.test(l) && l.split(/\s+/).length <= 7;

/** The sentences of the document that limit this person's whole cover, as printed; empty when there are none or too many. */
export function coveredOnly(text: string, relationship: string | null): string[] {
  const shapes = [...WHOLE, ...KINDS.filter(([, re]) => re.test(relationship ?? "")).map(([w]) => String.raw`(?:${w})${WHICH}\s+${ONLY}`)].map(whole);
  const lines = text.replace(/\r/g, "").replace(/\n(?=[ \t]*[a-z])/g, " ").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const said: string[] = [];
  for (const [i, l] of lines.entries()) {
    const sentences = l.split(/(?<=[.!])\s+(?=[A-Z])/);
    for (const [k, s] of sentences.entries()) {
      const flat = s.replace(/[.!]$/, "");
      if (!shapes.some((re) => re.test(flat)) || ORDINARY.test(flat.replace(/^.*?\b(?:only|when|if|day)\b/i, ""))) continue;
      // The next sentence takes it back, or the heading right above gives it to one part of the cover.
      const next = sentences[k + 1] ?? lines[i + 1] ?? "", above = k ? "" : lines[i - 1] ?? "";
      if (/^(?:this|it|except|however|but|unless|provided)\b/i.test(next) || PART.test(above)) return [];
      // The nearest title above it, past the paper's own name at the top.
      const title = lines.slice(3, i).filter(isTitle).at(-1);
      if (title && BENEFIT_TITLE.test(title)) return [];
      if (!said.includes(flat)) said.push(flat);
    }
  }
  return said.length <= 2 ? said : [];
}

export type OnlyDocument = { id: string; only_text?: string | null };
/** Each tile's line: a document's sentences stand on the first tile it is behind, never on every one. */
export function coveredOnlyNotes(tiles: readonly { category: string; documents: readonly OnlyDocument[] }[], relationship: string | null): Map<string, string> {
  const out = new Map<string, string>(), told = new Set<string>();
  for (const t of tiles) {
    // Two policies on one tile: whose limit it is can't be told from the card, and the other may cover without it.
    const d = t.documents.length === 1 ? t.documents[0] : undefined;
    if (!d?.only_text || told.has(d.id)) continue;
    const said = coveredOnly(d.only_text, relationship);
    if (said.length) { out.set(t.category, `Printed on this policy: ${said.join(". ")}`); told.add(d.id); }
  }
  return out;
}
