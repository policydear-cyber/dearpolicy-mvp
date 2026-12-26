/** A page uploaded on its own ("Page 2 of 4", no name on it) belongs with the policy it is a page of. Home asked whose it was,
 * though the policy it was torn from was on file (Test engineer). Whose it is follows only from the page's own print: the same
 * policy number and the same page count as one person's schedule, and a page that schedule does not hold. Pure. */
import { printedPageLabel } from "@/lib/documents/messy";
import { nameKey } from "@/lib/policies/name-dismissals";

export type FiledPaper = { id: string; policyNumber: string | null; productName: string | null; insurer: string | null; pages: string[]; memberIds: string[] };

export const policyNumberKey = (n: string | null) => { const key = (n ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase(); return key.length >= 5 && /\d/.test(key) ? key : null; };
const labels = (paper: FiledPaper) => paper.pages.map(printedPageLabel);

/** The one person whose schedule these loose pages complete, or null. `schedules` are the personal papers on file. */
export function loosePageOwner(loose: FiledPaper, schedules: FiledPaper[]): string | null {
  const number = policyNumberKey(loose.policyNumber), own = labels(loose);
  if (!number || !own.length || own.some((l) => !l || l.page < 2 || l.of !== own[0]!.of || l.page > l.of)) return null;
  const differs = (a: string | null, b: string | null) => !!a && !!b && nameKey(a) !== nameKey(b);
  const same = schedules.filter((s) => s.id !== loose.id && policyNumberKey(s.policyNumber) === number);
  // One number can be a scheme's, with a schedule for each member: then the page could be anyone's.
  const people = new Set(same.flatMap((s) => s.memberIds));
  if (people.size !== 1 || same.some((s) => !s.memberIds.length)) return null;
  const holds = same.some((s) => {
    const printed = labels(s).filter((l) => !!l);
    return printed.some((l) => l.page === 1 && l.of === own[0]!.of) && !own.some((o) => printed.some((l) => l.of === o!.of && l.page === o!.page))
      && !differs(s.productName, loose.productName) && !differs(s.insurer, loose.insurer);
  });
  return holds ? [...people][0] : null;
}
