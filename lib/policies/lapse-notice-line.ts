/** Home's words for an insurer's lapse notice (lib/policies/lapse-notice.ts). Pure, safe for the browser. */
/** kind: how the policy ended, as printed; a lapse when absent. */
/** sentence: the notice's own sentence saying so, when one is found. */
/** goesOn: what the same notice goes on to print: "cover" (back in force, reinstated, paid-up, continues), "resumed"
 * (premiums resumed) or "received" (a payment received). Only "cover" is the insurer saying cover continues. */
export type LapseNotice = { printed: string; mayReinstate: boolean; kind?: "terminated" | "surrendered" | "cancelled"; sentence?: string; goesOn?: "cover" | "resumed" | "received" };
export type LapseNoticeDoc = { id: string; product_name: string | null; original_filename: string | null; insurer: string | null; document_role: string | null; policy_number: string | null } & LapseNotice;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const FULL = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The printed date in Home's style, "1 Mar 2025", so it reads like "Cover until 28 Feb 2045" beside it (TE2 round 135 #2).
 * A written month is always safe to restyle; a date in figures only when it can be read one way ("15/08/2026": no
 * month 15). "01/03/2025" could be 1 March or 3 January, so it stays exactly as printed. Pure. */
export function printedDayShown(printed: string): string {
  const t = printed.trim();
  // A full month name or its usual short form ("Sept" too), never any word that starts like one ("Marvel": Critic #1327).
  const month = (w: string) => { const l = w.toLowerCase(), i = MONTHS.indexOf(l.slice(0, 3)); return i >= 0 && (l.length === 3 || l === "sept" || FULL[i] === l) ? i : -1; };
  const y = /(\d{4})$/.exec(t)?.[1] ?? /^(\d{4})-/.exec(t)?.[1];
  // A real calendar day: never "31 Feb".
  const ok = (d: number, m: number) => m >= 0 && m < 12 && d >= 1 && !!y && d <= new Date(Date.UTC(+y, m + 1, 0)).getUTCDate();
  let m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(t);
  if (m && ok(+m[1], month(m[2]))) return `${+m[1]} ${SHORT[month(m[2])]} ${m[3]}`;
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(t);
  if (m && ok(+m[2], month(m[1]))) return `${+m[2]} ${SHORT[month(m[1])]} ${m[3]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m && ok(+m[3], +m[2] - 1)) return `${+m[3]} ${SHORT[+m[2] - 1]} ${m[1]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) {
    const a = +m[1], b = +m[2];
    if (a > 12 && ok(a, b - 1)) return `${a} ${SHORT[b - 1]} ${m[3]}`;
    if (b > 12 && ok(b, a - 1)) return `${b} ${SHORT[a - 1]} ${m[3]}`;
  }
  return t;
}

/** What lapsed and when, as printed, and whether the notice offers reinstatement. Never more than the notice prints. */
export function lapseNoticeLine(title: string, notice: LapseNotice): string {
  const ended = notice.kind ? `was ${notice.kind} on` : "lapsed on";
  const said = `${title} ${ended} ${printedDayShown(notice.printed)}, as printed in the insurer's notice.`;
  // The notice itself says cover goes on after that: said beside the lapse, so the line never reads as "no cover" above a
  // policy the page still shows as cover (TE2 on #1387). No offer of reinstatement then: it is not needed.
  // Only what it prints: a payment received or premiums resumed is not the insurer's word that cover continues (Critic).
  if (notice.goesOn) return `${said} The same notice says ${notice.goesOn === "cover" ? "cover continues" : notice.goesOn === "resumed" ? "premiums have resumed" : "a payment was since received"}.`;
  return `${said}${notice.mayReinstate ? " The notice says it may be reinstated." : ""}`;
}

/** An insurer's warning that a premium is unpaid and the policy lapses on a printed date still ahead
 * (lib/policies/lapse-warning.ts): the policy is in force, so this is a date to act by, said as printed, never an amount
 * (TE2 round 146 #1: a grace-period letter showed nowhere while Home said "Covered"). Pure. */
export function lapseWarningLine(title: string | null, lapsesOn: string): string {
  return `${title ?? "A policy"} lapses on ${printedDayShown(lapsesOn)} unless the unpaid premium is paid, as printed in the insurer's notice.`;
}

/** Home's line for an insurer's approval of a treatment that ends on a printed day still ahead (lib/policies/letter-asks.ts
 * approvalUntil): the day alone, never the letter's amount (TE2 round 168 #3). Pure. */
export function approvalUntilLine(title: string | null, until: string): string {
  return `The insurer’s approval of treatment${title ? ` under ${title}` : ""} is valid until ${printedDayShown(until)}, as printed in its letter.`;
}

/** Home's line for papers an insurer's letter asks for by a date still ahead (lib/policies/letter-asks.ts): which policy,
 * then the letter's own sentence (TE2 round 158 #1). `to`: whose letter it is, when it is not the person shown (what a letter
 * to a parent says of "your baby"; TE2 round 169 #1). `declined`: the sentence says "if you disagree" and the letter is about a claim (round 170 #1). Pure. */
export function letterAskLine(title: string | null, sentence: string, to?: string | null, declined?: boolean, /** The policy's own paper says it, not a letter (baby-plan-lines.ts). */ paper?: boolean): string {
  if (paper) return `${title ?? "A policy on file"} prints: “${sentence}”`;
  return `The insurer’s letter${to ? ` to ${to}` : ""}${declined ? ` about a claim${title ? ` on ${title}` : ""}` : title ? ` about ${title}` : ""} says: “${sentence}”`;
}
