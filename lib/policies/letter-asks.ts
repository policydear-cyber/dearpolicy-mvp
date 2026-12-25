/**
 * What an insurer's letter asks the household to send, by a printed date still ahead ("Please send us the death certificate
 * and your bank details by 31/01/2027."). The one date a family with a claim must act on was only inside the letter: Home
 * and Documents said nothing (TE2 round 158 #1). Said in the letter's own words, never as cover, and never a claim result.
 * A premium to pay by a date is the lapse warning's (lib/policies/lapse-warning.ts), not this.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayOf } from "@/lib/policies/policy-dates";
import { lapseWarningTitle, maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { normalizedIdentifier } from "@/lib/policies/document-name";

const GIVE = String.raw`(?:send|submit|provide|return|give|upload|mail|e-?mail|forward|complete|sign|reply\s+with|let\s+us\s+have)`;
/** The sentence asks this household for something to be sent: "please send ...", "you must submit ...", "we need your ...",
 * "the form must reach us". "We require all insurers", "we need to update" and "Dr Lim must be sent the report" do not. */
const ASK = new RegExp(String.raw`(?:^|,\s+|^could\s+you\s+|\bto\s+proceed,?\s+)(?:please|kindly)\s+(?:also\s+)?(?:${GIVE}\b|(?:ensure|make\s+sure)\b.*\breach(?:es)?\s+us\b)|^${GIVE}\s+us\b|\byou\s+(?:must|need\s+to|are\s+required\s+to|should)\s+${GIVE}\b|\bwe\s+(?:will\s+|still\s+|also\s+)*(?:need|require)\s+(?:(?:to\s+(?:see|have|receive)|sight\s+of)\s+)?(?:your|the|an?|these|this|copies|proof|certified|original|completed|signed)\b|^(?!claims?\b|all\b|any\b)(?:the|your|these|this|completed|signed|original)\b.*\b(?:must|should)\s+(?:reach\s+us|be\s+(?:sent|received|submitted|returned)(?!\s+(?:the|an?|your|our)\b))`, "i");
/** The day comes first or last: "You have until 31/01/2027 to send us ...", "Deadline to submit your claim documents:
 * 31/01/2027". Also "All claim documents should be submitted by ..." in a letter with a day printed (TE2 on #1476). */
const UNTIL = new RegExp(String.raw`^you\s+have\s+until\s+(?:the\s+)?${PRINTED_DATE}\s+to\s+${GIVE}\b`, "i");
const DEADLINE = new RegExp(String.raw`^(?:deadline|last\s+(?:day|date))\s+(?:to|for\s+you\s+to)\s+${GIVE}\b[^:]*(?::|\s+is)\s*${PRINTED_DATE}\.?$`, "i");
const ALL_PAPERS = /^all\s+(?:(?:the|your|claim|supporting|original|required)\s+)*(?:documents|papers|forms|receipts)\s+(?:must|should)\s+be\s+(?:sent|submitted|returned)\b/i;
/** "We need the following by 31/01/2027:", then a list of papers. */
const LIST_LEAD = new RegExp(String.raw`\b(?:the\s+following|these|(?:by|before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE})\b.*:$`, "i");
const BULLET = /^(?:[-*•·–▪●☐□]|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)])\s+/i;
/** Between a lead line and its list, until the sentence is shown. */
const LISTED = "\u0002";
/** What is asked for is a paper or details, not a payment. */
const PAPER = /\b(?:certificates?|documents?|papers|forms?|reports?|receipts?|bills|invoices?|bank\s+(?:account\s+)?details|cop(?:y|ies)|proof|evidence|statements?|questionnaires?|summar(?:y|ies)|vouchers?|information|records|passport)\b/i;
/** An offer, a rule or a payment, not something this household was asked to send. */
const NOT_THIS = /\b(?:if|unless|in\s+case|should\s+you|whether|wish|would\s+like|want\s+to|prefer|optional|survey|feedback|premiums?|pay(?:ment)?s?|outstanding\s+(?:amount|balance|sum)|giro|example|e\.g\.|sample|specimen|illustrat\w*|discounts?|promotion\w*|prize|win|enjoy|switch|upgrade|renewal|opt[\s-]?(?:out|in)|for\s+an?\s+(?:full\s+)?refund|free[\s-]look|cooling[\s-]off|nominat\w*|cancel\w*|accountant|tax|any\s+claims?|claims\s+(?:for|arising|made)|all\s+claims?|do\s+not|no\s+longer|not\s+need)\b|\bto\s+(?:your|the|a)\s+(?:doctor|clinic|employer|agent|bank)\b/i;
/** "Receipts for treatment before 31/01/2027": that day is the treatment's, not the day to send them by. */
const DAY_OF_CARE = /\b(?:treatments?|stay|admission|visits?|incurred|dated|issued|made|received|arising|expenses?|services?|care)\s+(?:on\s+or\s+)?before\b/i;
const BY = new RegExp(String.raw`\b(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}`, "gi");
/** A later letter about the same policy shows the papers came or the claim was decided. */
const ANSWERED = /\bwe\s+(?:have\s+)?(?:now\s+)?received\s+(?:all\s+)?(?:your|the)\s+(?:claim\s+)?(?:documents|papers|death\s+certificate|(?:claim\s+)?forms?)\b|\bno\s+further\s+(?:documents|papers|information)\b|\bclaim\s+(?:has\s+(?:now\s+)?been|is|was)\s+(?:now\s+)?(?:approved|accepted|settled|paid|declined|rejected|closed)\b|\bwe\s+(?:have\s+)?(?:now\s+)?(?:approved|accepted|settled|paid|declined|rejected)\s+(?:your|the|this)\s+(?:\w+\s+){0,2}claim\b|\bwe\s+(?:have\s+)?paid\s+(?:you\s+)?(?:[A-Z]{0,3}\$|[A-Z]{3}\s?)\d(?!.*\b(?:bonus|dividend|refund|interest|premium|coupon)\b)/i;
/** The same later letter says something is still to come. */
const STILL_NEEDED = /\b(?:still|also)\s+(?:need|require|waiting|awaiting|outstanding|missing|to\s+receive)\b|\b(?:remains?|are|is)\s+(?:still\s+)?outstanding\b|\bhave\s+not\s+(?:yet\s+)?received\b/i;

export type LetterAsk = { /** As printed. */ byText: string; sentence: string };

/** A lead line ending in a colon with the papers listed under it, as one sentence: "We need the following by 31/01/2027:
 * Death certificate; Bank details". A marked list ("- ", "1.") is read whole, whatever each line names ("- NRIC"); without
 * marks, only lines that name a paper. Where the list goes on in a way that is not certain it ends in "…", so a paper is
 * never left out without saying so. With no paper in it, the lead says nothing alone. */
function withLists(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()), out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!LIST_LEAD.test(lines[i])) { out.push(lines[i]); continue; }
    const items: string[] = [];
    let j = i + 1, more = false;
    while (j < lines.length && !lines[j]) j++;
    const marked = BULLET.test(lines[j] ?? "");
    for (; j < lines.length; j++) {
      const line = lines[j];
      if (!line) { let k = j; while (k < lines.length && !lines[k]) k++; if (marked && BULLET.test(lines[k] ?? "")) { j = k - 1; continue; } break; }
      const item = line.replace(BULLET, "").replace(/[;,.]$/, "").replace(/[;,]?\s+and$/i, "");
      if (marked && BULLET.test(line)) { items.push(item); continue; }
      // A marked item that wraps goes on in lower case.
      if (marked && /^[a-z(]/.test(line) && items.length) { items[items.length - 1] += ` ${item}`; continue; }
      if (!marked && item.length <= 80 && PAPER.test(item) && !/[!?:]|\.\s/.test(item) && !/^(?:please|we|you|if)\b|\b(?:is|are|will|has|have|can)\b/i.test(item)) { items.push(item); continue; }
      // A sentence, a greeting or a page mark ends the list; another short line may be one more paper.
      more = !marked && !/[.!?:]$/.test(line) && line.length <= 60 && !/^(?:please|we|you|if|yours|thank|sincerely|regards|kind|best|page|this|for|the|our)\b/i.test(line);
      break;
    }
    if (!items.some((x) => PAPER.test(x))) { out.push(lines[i]); continue; }
    const kept: string[] = [];
    for (const item of items) { if (kept.length === 6 || `${lines[i]} ${[...kept, item].join("; ")}`.length > 210) { more = true; break; } kept.push(item); }
    if (!kept.length) { out.push(lines[i]); continue; }
    out.push(`${lines[i]}${LISTED} ${kept.join("; ")}${more ? "; …" : ""}`, "");
    i = j - 1;
  }
  return out.join("\n");
}

const sentencesOf = (pages: { text: string }[]) => pages.flatMap((p) => withLists(p.text).replace(/(?<!\n)\n(?=[ \t]*[a-z])/g, " ")
  // A request that wraps before a capital ("Please send us the Death Certificate and / Bank Details by ...") is one sentence.
  .replace(/(^|\n)([ \t]*(?:please|kindly)\b[^\n]*[^.!?:;\s])[ \t]*\n(?=[ \t]*\S)/gi, "$1$2 ").split(/\n|(?<=[.!?])(?<!\b(?:Dr|Mr|Mrs|Ms|No)\.)\s+/))
  .map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);

/** The sentences of a letter that ask for papers by a printed date not yet passed, each once, soonest first. Pure. */
export function letterAsksOf(pages: { page: number; text: string }[], today: number): LetterAsk[] {
  const out = new Map<string, LetterAsk & { day: number }>();
  for (const said of sentencesOf(pages)) {
    // What rules a request out is looked for in the request, not in the papers listed ("Premium receipts").
    const sentence = said.replace(LISTED, ""), request = said.split(LISTED)[0];
    const first = UNTIL.exec(sentence) ?? DEADLINE.exec(sentence), all = ALL_PAPERS.test(sentence);
    if (sentence.length > 220 || !(first || all || ASK.test(sentence)) || !PAPER.test(sentence) || NOT_THIS.test(all ? request.replace(/^all\s+(?:your\s+)?claim\s/i, "") : request) || DAY_OF_CARE.test(request)) continue;
    const dates = (first ? [first] : [...request.matchAll(BY)]).flatMap((m) => { const day = dayOf(m[1]); return day == null ? [] : [{ day, byText: m[1] }]; });
    // Two different dates in one sentence: which one to act by is not known.
    if (!dates.length || new Set(dates.map((d) => d.day)).size > 1 || dates[0].day < today) continue;
    out.set(sentence.toLowerCase(), { sentence, ...dates[0] });
  }
  return [...out.values()].sort((a, b) => a.day - b.day).map(({ day: _day, ...a }) => a);
}

/** Whether a letter says the papers were received or the claim was decided. Pure. */
export function letterAnswersAsk(pages: { page: number; text: string }[]): boolean {
  const said = sentencesOf(pages);
  return !said.some((s) => STILL_NEEDED.test(s)) && said.some((s) => ANSWERED.test(s) && !/\b(?:if|once|when|after|until|unless|before)\b/i.test(s));
}

export type LetterAskDoc = { documentId: string; title: string | null; sentence: string; byText: string };

/** The person's own letters (linked to them, or carrying the number of a policy of theirs) that ask for papers by a date
 * still ahead. One that another current letter of the same policy, printed on a later day, answers is left out. */
export async function letterAsksFor(accountId: string, familyMemberId: string, today: number): Promise<LetterAskDoc[]> {
  const letters = await noticesAbout(accountId, familyMemberId, ["insurer_letter", "claim_decision"], null);
  const seen = new Set<string>();
  return letters.flatMap((d) => {
    const asks = letterAsksOf(d.pages, today);
    if (!asks.length) return [];
    const number = normalizedIdentifier(d.policy_number);
    if (number && d.day != null && letters.some((o) => o.id !== d.id && normalizedIdentifier(o.policy_number) === number && maybeSameInsurer(o.insurer, d.insurer) && o.day != null && o.day > d.day! && letterAnswersAsk(o.pages))) return [];
    const title = lapseWarningTitle(d);
    // The same letter uploaded twice asks once.
    return asks.filter((a) => { const k = `${number}|${a.sentence.toLowerCase()}`; return !seen.has(k) && !!seen.add(k); }).map((a) => ({ documentId: d.id, title, ...a }));
  });
}
