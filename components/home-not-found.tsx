import Link from "next/link";
import { Icon, coverIcon } from "@/components/icons";
import { useCanManageHousehold } from "@/components/household-role";
import { stepBesideLink } from "@/lib/policies/member-step";
import { planWords } from "@/lib/coverage/part-of-plan";
import { GAP_CATEGORIES } from "@/lib/coverage/gap-categories";

export { GAP_CATEGORIES };
export type PaperSaid = { papers: string[]; title: string; scheme?: true };
/** "A receipt is on file for Harbour Shield, but not its schedule, which would show what it covers:". Never "only a receipt": a
 * claim letter of the policy may be on file too (Critic). */
export const paperWords = ({ papers, title, scheme }: PaperSaid) => { const said = papers.length === 1 ? `${papers[0]} is` : `${papers.slice(0, -1).join(", ")} and ${papers.at(-1)} are`; return `${said[0].toUpperCase()}${said.slice(1)} on file for ${title}, but ${scheme ? `${papers.length === 1 ? "it doesn\u2019t" : "they don\u2019t"} show what it covers:` : "not its schedule, which would show what it covers:"}`; };

/** "Found in Mallow Term Life Plan, which is not linked to anyone yet:" */
export const waitingWords = (titles: string[]) => `Found in ${titles.length === 1 ? titles[0] : `${titles.slice(0, -1).join(", ")} and ${titles.at(-1)}`}, which ${titles.length === 1 ? "is" : "are"} not linked to anyone yet:`;

/** A relationship that names a child or other dependant (Family's free-text label), who earns no income to protect. */
const DEPENDANT = /\b(?:(?:step|grand|god)?(?:son|daughter|child)|kid|baby|infant|dependant|dependent)\b(?!-in-law)/i;

/** The gaps for a person, in GAP_CATEGORIES order: `missing`, main kinds with nothing found; `onFile`, kinds found only in
 * wording or a booklet that no plan of the person's is shown to include (Critic #519 M1: these WERE found in the
 * documents, so they are never said to be missing, only not on the person's own policy). Disability Income is never a gap
 * for a child or other dependant. */
export function homeGaps(coverages: { category: string; status: string; partOf?: string[]; paperOnly?: PaperSaid[]; waitingIn?: string[] }[], relationship?: string | null, under18 = false, over70 = false): { missing: string[]; onFile: string[]; partOf?: { category: string; kinds: string[] }[]; paperOnly?: (PaperSaid & { category: string })[]; waiting?: { category: string; titles: string[] }[] } {
  const status = new Map(coverages.map((c) => [c.category, c.status]));
  const kinds = GAP_CATEGORIES.filter((c) => !(c === "Disability Income" && DEPENDANT.test(relationship ?? "")));
  const open = kinds.filter((c) => status.get(c) !== "covered");
  // A child under 18 is never told that cover for death or permanent disability is a gap (TE2 round 161 #2, as Home's example
  // questions: round 132 #2). Cover of these kinds that is on file still shows.
  // Nor someone of 70 or more that cover for lost income or permanent disability is one: those plans end by then (TE2 round 163 #4).
  const notForThem = (c: string) => (under18 && (c === "Death" || c === "Total Permanent Disability")) || (over70 && (c === "Disability Income" || c === "Total Permanent Disability"));
  // Held only as a benefit of a car, travel or home policy (lib/coverage/part-of-plan.ts): said beside the gaps, since that
  // policy pays only for what it is about (TE2 round 176 #4).
  const partOf = kinds.flatMap((c) => { const x = coverages.find((y) => y.category === c && y.status === "covered"); return x?.partOf?.length && !notForThem(c) ? [{ category: c, kinds: x.partOf }] : []; });
  // Known only from a receipt, statement or welcome letter of their own plan (lib/coverage/paper-only.ts): no gap, said by name.
  const paperOnly = open.flatMap((c) => (status.get(c) === "on_file" ? [] : coverages.find((y) => y.category === c)?.paperOnly ?? []).map((x) => ({ category: c, papers: x.papers, title: x.title, ...(x.scheme ? { scheme: x.scheme } : {}) })));
  // Printed on a schedule nobody is linked to yet, which Home asks about (lib/home/waiting-kinds.ts): no gap until it is answered.
  const waiting = open.flatMap((c) => { const x = coverages.find((y) => y.category === c)?.waitingIn; return x?.length && status.get(c) !== "on_file" && !paperOnly.some((p) => p.category === c) && !notForThem(c) ? [{ category: c, titles: x }] : []; });
  const named = new Set([...paperOnly, ...waiting].map((x) => x.category));
  return { missing: open.filter((c) => status.get(c) !== "on_file" && !notForThem(c) && !named.has(c)), onFile: open.filter((c) => status.get(c) === "on_file"), ...(partOf.length ? { partOf } : {}), ...(paperOnly.length ? { paperOnly } : {}), ...(waiting.length ? { waiting } : {}) };
}

/** Home's gaps, under the cards: "No cover of these kinds was found", never "not covered", since a policy not uploaded
 * may hold it (missing information is not an exclusion), and the box says so. `note`: the whole line said when some of
 * the person's documents were not fully read (lib/policies/not-fully-read.ts). `pending`: some of them may hold a kind of
 * cover nothing shows yet (an unread travel schedule), so no kind is named as a gap until they are read; one line says
 * when gaps show instead (design review 2, Critic finding 2). Each gap links to its own Coverage answer, which names
 * anything on file for it. A kind found only in wording says what that means in plain words (Live tester 12 Dec: a new
 * household could not tell whether it was a real gap) and what would show it as cover, without telling anyone to buy.
 * No product or insurer is suggested; the Learn guide explains what each kind is for. */
export function HomeNotFound({missing,onFile=[],partOf=[],paperOnly=[],waiting=[],memberId,name,note,pending=false,saidDied=false}:{missing:string[];onFile?:string[];partOf?:{category:string;kinds:string[]}[];paperOnly?:(PaperSaid&{category:string})[];waiting?:{category:string;titles:string[]}[];memberId:string;name?:string|null;note?:string|null;pending?:boolean;saidDied?:boolean}){
  // Uploading is the household owner's (components/household-role): a member is told who can add it.
  const canManage=useCanManageHousehold();
  // A letter on file says this person has died (lib/family/said-died.ts): no gaps for them (TE2 round 158 #4).
  if(saidDied||(!missing.length&&!onFile.length&&!partOf.length&&!paperOnly.length&&!waiting.length))return null;
  const whose=name?`${name}\u2019s documents`:"your documents";
  const own=name?`${name}\u2019s own policy`:"your own policy";
  const who=name?`${name} has`:"you have";
  // Until every document is read there are no gaps to show: no heading or placeholder, only the not-fully-read note (value audit, 16 Dec).
  if(pending)return note?<section className="home-gaps" data-testid="home-gaps" aria-label="Documents not fully read"><small className="home-gaps-note">{stepBesideLink(note,canManage)} <Link className="text-link" href="/policies" data-testid="home-gaps-note-link">Open Documents</Link></small></section>:null;
  const chips=(list:string[])=><ul className="home-gap-list">{list.map(c=><li key={c}><Link className="home-gap" href={`/coverage?member=${encodeURIComponent(memberId)}&category=${encodeURIComponent(c)}`}><Icon name={coverIcon(c)}/>{c}</Link></li>)}</ul>;
  return <section className="home-gaps" data-testid="home-gaps" aria-labelledby="home-gaps-title">
    <h2 id="home-gaps-title">Gaps to consider</h2>
      {!!missing.length&&<><p>{note?`No cover of these kinds was found in what DearPolicy could read of ${whose}.`:`No cover of these kinds was found in ${whose}.`}</p>{chips(missing)}</>}
      {[...new Set(partOf.map(x=>planWords(x.kinds)))].map(words=><div key={words} data-testid="home-gaps-part-of"><p>{`Found only in ${words}:`}</p>{chips(partOf.filter(x=>planWords(x.kinds)===words).map(x=>x.category))}</div>)}
      {paperOnly.map(x=><div key={`${x.category}|${x.title}`} data-testid="home-gaps-paper-only"><p>{paperWords(x)}</p>{chips([x.category])}</div>)}
      {[...new Set(waiting.map(x=>waitingWords(x.titles)))].map(words=><div key={words} data-testid="home-gaps-waiting"><p>{words}</p>{chips(waiting.filter(x=>waitingWords(x.titles)===words).map(x=>x.category))}</div>)}
      {!!waiting.length&&<small>{canManage?<><Link className="text-link" href="/policies">Say whose {new Set(waiting.flatMap(x=>x.titles)).size===1?"it is":"they are"} on Documents</Link></>:"The household owner can say whose."}</small>}
      {!!onFile.length&&<><p>{`Found only in a booklet or wording, not yet shown on ${own}:`}</p>{chips(onFile)}<details className="home-gaps-why"><summary>What this means</summary><small data-testid="home-gaps-on-file-meaning">{`${onFile.length===1?"A booklet or policy wording on file describes this cover":"A booklet or policy wording on file describes these covers"}, but no schedule or certificate on file shows ${who} ${onFile.length===1?"it":"them"}. A schedule or certificate that names ${onFile.length===1?"it":"them"} would show ${onFile.length===1?"it":"them"} as cover here.`}</small></details></>}
      {!!missing.length&&<small>A policy that is not uploaded may still cover these.</small>}
    {note&&<small className="home-gaps-note">{stepBesideLink(note,canManage)} <Link className="text-link" href="/policies" data-testid="home-gaps-note-link">Open Documents</Link></small>}
    <p className="home-gaps-foot"><Link className="text-link" href="/learn/types-of-cover">What each type of cover is for</Link><span aria-hidden="true"> · </span>{canManage?<Link className="text-link" href="/policies">Have one of these? Upload it</Link>:<span>Have one of these? The household owner can upload it.</span>}</p>
  </section>;
}
