/**
 * Round 11: what a question takes for granted, checked against the documents
 * before it is answered -- "my Shield pays 100% right?", "my plan is the
 * private one right?", "my life insurance is $800k right?", "the PA pays
 * $2,000 for any fracture, correct?". The answer leads with a plain "No --"
 * (or "Yes --") taken from the printed lines, never a guess.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import type { ChatCitation } from "@/types";
import { piecesOf } from "./printed-lines";
import { citeLine } from "./answer-verification";
import { effectiveHouseholdCurrency } from "@/lib/documents/household-currency";
import { printedStatus, printedPeriodEnd, todayIso } from "./policy-status";

export type Premise = { kind: "full_pay" | "tier" | "private_full" | null; rewrite: string | null; figures: number[]; tier: string | null };
const CONFIRMING = /\b(?:right|correct|isn['’]?t it|is it|yes or no|true|am i right|ya|yah|hor|izzit)\s*\??\s*$|^\s*(?:so\s+)?(?:my|our|his|her|their|\w+['’]s)\b[^?]{0,80}\b(?:is|are|pays?|covers?)\b[^?]*\?\s*$/i;

export function premiseOf(question: string): Premise {
  const q = question.trim();
  const none: Premise = { kind: null, rewrite: null, figures: [], tier: null };
  if (!CONFIRMING.test(q)) return none;
  const figures = [...q.matchAll(/(?:S\$|SGD\s?|\$)\s?(\d[\d,]*(?:\.\d+)?)\s*(k|m|mil|million)?\b/gi)].map((m) => Number(m[1].replace(/,/g, "")) * (/^k$/i.test(m[2] ?? "") ? 1000 : /^m/i.test(m[2] ?? "") ? 1_000_000 : 1)).filter((n) => n > 0);
  // "Papa's Shield covers private hospital fully right?": what a private stay is cut to (pro-ration).
  if (/\bprivate\b/i.test(q) && /\b100\s?%|\b(?:fully|in full|everything|the whole (?:bill|amount)|all of (?:it|the bill))\b/i.test(q))
    return { kind: "private_full", rewrite: "what is the pro-ration if I stay in a private hospital?", figures: [], tier: "private" };
  if (/\b100\s?%|\b(?:fully|in full|everything|the whole (?:bill|amount)|all of (?:it|the bill)|every cent)\b/i.test(q) && /\b(?:shield|hospital|bill|medical|ward)\b/i.test(q) && !/\bprivate\b[^?]*\bfully\b/i.test(q))
    return { kind: "full_pay", rewrite: "what is the deductible and co-insurance on the hospital plan?", figures: [], tier: null };
  const tier = q.match(/\b(private(?: hospital)?|class a|a ward|b1|b2|c ward)\b/i)?.[1] ?? null;
  if (tier && /\bplan\b/i.test(q) && /\b(?:is|are)\b/i.test(q) && !/\bcovers?\b[^?]*\bfully\b/i.test(q))
    return { kind: "tier", rewrite: "which ward class is my plan?", figures, tier };
  return { ...none, figures };
}

/** The sentence that answers what was taken for granted, from the answer just built. */
export function premiseLead(p: Premise, details: string[]): string | null {
  if (p.kind === "full_pay") {
    if (!details.some((d) => /\bdeductible\b/i.test(d))) return null;
    return "No — the plan doesn’t pay the whole bill. You pay the deductible first, then a share of the rest (co-insurance), as your documents print below; a rider may pay part of that share.";
  }
  if (p.kind === "private_full") {
    const pct = details.map((d) => d.match(/pro-?ration[^:—]*private hospital[^:]*:\s*(?:pro-ration factor of )?(\d{1,3})\s?%/i)?.[1]).find(Boolean);
    if (!pct) return null;
    return "No — a stay in a private hospital is not paid in full on this plan: the bill is first cut to " + pct + "% (pro-ration), and the deductible and co-insurance still apply.";
  }
  if (p.kind === "tier" && p.tier) {
    const column = details.map((d) => d.match(/the “([^”]+)” column of the benefit table applies/)?.[1]).find(Boolean);
    const plan = details.map((d) => d.match(/Plan:\s*([^—(]+?)(?:\s*\(|\s*—|,|$)/)?.[1]?.trim()).find(Boolean);
    if (!column) return null;
    const asked = p.tier.toLowerCase().replace(/ hospital$/, "");
    const same = column.toLowerCase().includes(asked) || (plan ?? "").toLowerCase().includes(asked);
    return same ? "Yes — your plan’s “" + column + "” column is the one that applies." : "No — " + (plan ? "your plan is the " + plan + ", so " : "") + "the “" + column + "” column of the benefit table applies, not " + (/^private/i.test(asked) ? "a private hospital plan" : asked) + ".";
  }
  return null;
}

/** Narrow independent correction to an explicit personal life-cover
 * premise. It cannot lift an unrelated held formula into a claim estimate. */
export function selfLifeAmountPremise(question:string,premise:Premise):boolean{
 const m=/^\s*(?:so\s+)?my (?:own )?(?:life (?:insurance|cover|policy)|death (?:cover|benefit|sum (?:insured|assured)))\s+(?:is|says|states|has)\s+(?:S\$|SGD\s?|\$)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*([km])?\s*[, ]*(?:right|correct|isn['’]?t it|is it|true|am i right|ya|yah|hor|izzit)\s*\??\s*$/i.exec(question);
 if(!m||premise.figures.length!==1)return false;
 const value=Number(m[1].replace(/,/g,"")+(m[2]?"."+m[2]:""))*(m[3]?.toLowerCase()==="k"?1000:m[3]?.toLowerCase()==="m"?1000000:1);
 return Number.isFinite(value)&&value>0&&value===premise.figures[0];
}
export function exactLifeDeathPremiseRow(line:string,figure:number):{quote:string;money:string}|null{
 const cells=line.trim().split("\t").map(c=>c.trim());
 if(cells.length!==2||!/^(?:sum (?:assured|insured)\s*[-–—:]\s*death(?: benefit)?|death (?:sum (?:assured|insured)|benefit))$/i.test(cells[0]))return null;
 const m=/^(S\$|SGD)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(00))?$/i.exec(cells[1]);
 if(!m||Number(m[2].replace(/,/g,""))!==figure)return null;
 return {quote:line.trim(),money:cells[1]};
}
type LifePremisePage={page:number;text:string;method:string|null};
export function exactLifeDeathPremiseSource(pages:readonly LifePremisePage[],ownerFull:string,figure:number):{page:number;quote:string;money:string;reduction:string|null}|null{
 const exactName=(name:string)=>name.trim().replace(/\s+/g," ").toLowerCase();
 if(!ownerFull.trim()||!pages.length||new Set(pages.map(p=>p.page)).size!==pages.length||
    pages.some(p=>p.method!=="native"||!Number.isInteger(p.page)||p.page<1||!p.text?.trim()))return null;
 const insured:{page:number;name:string}[]=[],death:{page:number;quote:string;money:string}[]=[];
 for(const p of pages){
   for(const line of p.text.split(/\r?\n/)){
     if(/^\s*(?:life assured|life insured|insured life)\b/i.test(line)){
       const cells=line.trim().split("\t").map(c=>c.trim());
       if(cells.length!==2||!/^(?:life assured|life insured|insured life)$/i.test(cells[0])||!cells[1])return null;
       insured.push({page:p.page,name:cells[1]});
     }
     if(/^\s*(?:sum (?:assured|insured)\s*[-–—:]\s*death\b|death (?:sum (?:assured|insured)|benefit)\b)/i.test(line)){
       // The accelerator prose can wrap at precisely "death sum
       // assured". It is not another tabular amount; exempt only the
       // exact continuation when the complete printed clause is present.
       if(!line.includes("\t")&&/^death sum (?:assured|insured) by the same amount\.$/i.test(line.trim())&&
          /\b(?:The )?critical illness benefit is an acceleration of the death benefit:\s*any amount paid for a critical illness reduces the death sum (?:assured|insured) by the same amount\./i.test(p.text.replace(/\s+/g," ")))continue;
       const exact=exactLifeDeathPremiseRow(line,figure);
       if(!exact)return null;
       death.push({page:p.page,...exact});
     }
   }
 }
 if(insured.length!==1||death.length!==1||insured[0].page!==death[0].page||exactName(insured[0].name)!==exactName(ownerFull))return null;
 const hit=death[0],source=pages.find(p=>p.page===hit.page)!.text.replace(/\s+/g," ");
 if(/\b(?:illustration|illustrative|hypothetical|example|sample|for discussion|not a policy|not insured|not covered|subject to approval)\b/i.test(source))return null;
 const reductions=[...source.matchAll(/\b(?:The )?critical illness benefit is an acceleration of the death benefit:\s*any amount paid for a critical illness reduces the death sum (?:assured|insured) by the same amount\./gi)];
 if(/\b(?:accelerat\w*|reduces? the death)\b/i.test(source)&&reductions.length!==1)return null;
 return {...hit,reduction:reductions[0]?.[0]??null};
}
export async function currentOtherLifePremise(args:{accountId:string;selfId:string;figure:number;question:string;now?:Date}):Promise<{lead:string;details:string[];citation:ChatCitation}|null>{
 if(!selfLifeAmountPremise(args.question,premiseOf(args.question))||!Number.isFinite(args.figure)||args.figure<=0||premiseOf(args.question).figures[0]!==args.figure)return null;
 const exclusions=await query<{present:boolean}>("SELECT to_regclass('public.policy_member_exclusions') IS NOT NULL AS present").catch(()=>null);
 if(!exclusions||exclusions.rows.length!==1)return null;
 const noExclusion=exclusions.rows[0].present?`AND NOT EXISTS(SELECT 1 FROM policy_member_exclusions x WHERE x.account_id=p.account_id AND x.policy_id=p.id AND x.family_member_id=f.id)`:"";
 // The existing current-personal-document scope, restricted to a
 // current active selected self and an explicit life-policy type.
 type Page=LifePremisePage&{policyId:string;name:string;ownerId:string;ownerName:string;ownerFull:string;hash:string;currency:string|null;expiry:string|null};
 const read=()=>query<Page>(
  `SELECT p.id::text AS "policyId",coalesce(p.product_name,p.original_filename) AS name,
      f.id::text AS "ownerId",coalesce(nullif(f.preferred_name,''),f.display_name) AS "ownerName",f.display_name AS "ownerFull",
      p.file_hash AS hash,to_jsonb(a)->>'currency' AS currency,p.renewal_or_expiry_date::text AS expiry,
      pp.page_number AS page,pp.text,to_jsonb(pp)->>'extraction_method' AS method
    FROM policies p JOIN accounts a ON a.id=p.account_id
    JOIN family_members self ON self.id=$2 AND self.account_id=p.account_id
    JOIN family_members f ON f.id=p.family_member_id AND f.account_id=p.account_id
    JOIN policy_members pm ON pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=f.id
    JOIN policy_pages pp ON pp.policy_id=p.id AND pp.account_id=p.account_id
    WHERE p.account_id=$1 AND lower(self.relationship)='self'
      AND ${activePredicate("p")} AND ${activePredicate("a")} AND ${activePredicate("self")} AND ${activePredicate("f")}
      AND p.superseded_at IS NULL AND p.processing_status='ready' AND p.quarantine_status='scan_clean'
      AND p.scanned_at IS NOT NULL AND NULLIF(p.scan_provider,'') IS NOT NULL AND p.file_hash IS NOT NULL
      AND p.personal_coverage_confirmed=true AND p.document_role IN ('personal_schedule','certificate')
      AND lower(coalesce(p.policy_type,'')) ~ '(term life|whole life|life insurance|life cover)'
      AND lower(coalesce(p.policy_type,'')) !~ '(group|accident|travel)'
      AND pm.source<>'scheme_reference_match'
      AND NOT EXISTS(SELECT 1 FROM policy_members x WHERE x.account_id=p.account_id AND x.policy_id=p.id AND x.family_member_id<>f.id)
      ${noExclusion} ORDER BY p.id,pp.page_number`,[args.accountId,args.selfId]).catch(()=>null);
 const pages=await read();
 if(!pages||!pages.rows.length)return null;
 const bare=/(?:\s|^)\$\s?\d/.test(args.question);
 const household=effectiveHouseholdCurrency(pages.rows[0].currency);
 if(bare&&household!==null&&household!=="SGD")return null;
 const hits:{row:Page;source:NonNullable<ReturnType<typeof exactLifeDeathPremiseSource>>}[]=[];
 const today=todayIso(args.now);
 for(const policyId of new Set(pages.rows.map(p=>p.policyId))){
   const rows=pages.rows.filter(p=>p.policyId===policyId),row=rows[0];
   if(!row.ownerFull||!row.ownerName||!row.hash||!row.name||rows.some(p=>p.ownerId!==row.ownerId||p.hash!==row.hash||p.currency!==row.currency||p.expiry!==row.expiry))continue;
   const source=exactLifeDeathPremiseSource(rows,row.ownerFull,args.figure);
   if(!source)continue;
   const printed=printedStatus(rows,row.expiry,today),period=printedPeriodEnd(rows);
   if(printed.state==="lapsed"||printed.state==="grace_passed"||(row.expiry&&row.expiry.slice(0,10)<today)||(period&&period.iso<today))continue;
   hits.push({row,source});
 }
 if(hits.length!==1||hits[0].row.ownerId===args.selfId)return null;
 // A fresh statement must reproduce the entire current candidate
 // document/ownership/source set; no atomic cross-table lock is claimed.
 const fresh=await read();
 if(!fresh||JSON.stringify(fresh.rows)!==JSON.stringify(pages.rows))return null;
 const {row,source}=hits[0];
 const lead=(bare&&household===null?"If you mean Singapore dollars, that printed death sum is on ":"That printed death sum is on ")+row.ownerName+"’s "+row.name+" document. I haven’t confirmed it as your own or as current cover.";
 const detail=row.name+" — “"+source.quote.replace(/\t+/g,": ")+"” (page "+source.page+").";
 const details=[detail,...(source.reduction?["The same document prints: “"+source.reduction+"” (page "+source.page+")."]:[])];
 const citation:ChatCitation={chunkId:"page:"+row.policyId+":"+source.page,policyId:row.policyId,policyName:row.name,pageStart:source.page,pageEnd:source.page,excerpt:source.quote,personalEvidence:false,evidenceLabel:"Printed document wording"};
 for(const text of details)citeLine(null,text,{policyId:row.policyId,pageStart:source.page});
 return {lead,details,citation};
}

/** A figure the person stated that the answer does not show: where the documents print it, if anywhere. */
export async function figurePremise(args: { accountId: string; question: string; figures: number[]; answerText: string; peopleIds: string[]; selfIds: string[] }): Promise<{ lead: string; detail: string | null; citation: ChatCitation | null } | null> {
  const shown = args.answerText.replace(/,/g, "");
  const figure = args.figures.find((n) => !new RegExp("(?<![\\d.])" + String(n) + "(?:\\.00)?(?![\\d])").test(shown));
  if (figure == null) return null;
  const rows = (await query<{ id: string; name: string; page: number; text: string; owners: string[] | null; owner_ids: string[] | null }>(
    `SELECT p.id::text id, coalesce(p.product_name, p.original_filename) name, pp.page_number page, pp.text,
            array_agg(DISTINCT coalesce(nullif(fm.preferred_name,''), fm.display_name)) FILTER (WHERE fm.id IS NOT NULL) owners,
            array_agg(DISTINCT fm.id::text) FILTER (WHERE fm.id IS NOT NULL) owner_ids
       FROM policy_pages pp JOIN policies p ON p.id=pp.policy_id AND p.account_id=pp.account_id
       LEFT JOIN policy_members pm ON pm.policy_id=p.id AND pm.account_id=p.account_id LEFT JOIN family_members fm ON fm.id=pm.family_member_id
      WHERE pp.account_id=$1 AND ${activePredicate("p")} AND p.processing_status='ready' AND p.superseded_at IS NULL
      GROUP BY p.id, p.product_name, p.original_filename, pp.page_number, pp.text ORDER BY p.id, pp.page_number`, [args.accountId]).catch(() => ({ rows: [] as never[] }))).rows;
  const printed = new RegExp("(?:S\\$|SGD\\s?)\\s?" + figure.toLocaleString("en-US").replace(/[.,]/g, "\\$&") + "(?:\\.00)?(?![\\d,])");
  // The line about what was asked ("fracture"), not any line that happens to print the same figure.
  const asked = new Set(args.question.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4).map((w) => w.slice(0, 5)));
  const overlap = (line: string) => line.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && asked.has(w.slice(0, 5))).length;
  // A printed line on its own (a schedule row) before a joined-up sentence of several rows.
  const linesOf = (text: string) => { const raw = text.split(/\r?\n/).map((l) => l.replace(/\t+/g, " · ").replace(/\s+/g, " ").trim()).filter((l) => l.length >= 6 && l.length <= 240); return raw.some((l) => printed.test(l)) ? raw : piecesOf(text); };
  const hits = rows.flatMap((r) => linesOf(r.text).filter((l) => printed.test(l)).map((line) => ({ ...r, line, score: overlap(line) }))).sort((a, b) => b.score - a.score);
  const own = hits.find((h) => h.score > 0 && (h.owner_ids ?? []).some((o) => args.peopleIds.includes(o)));
  const other = own ? null : hits.find((h) => (h.owners ?? []).length);
  // The quoted line's figure is read from its own page (resolved on that page at save time).
  for (const h of [own, other]) if (h) citeLine(null, h.name + " — “" + h.line.replace(/[.;\s]+$/, "") + "” (page " + h.page + ").", { policyId: h.id, pageStart: h.page });
  // Gate R17: the household's own figure is never restated as what a policy pays or holds; the printed line below
  // (cited to its page) states it, and a lead that repeats it says it is theirs, exactly as they wrote it.
  if (own) return { lead: "Not quite — that figure is not what it pays for this in general; the line that prints it is first below.", detail: own.name + " — “" + own.line.replace(/[.;\s]+$/, "") + "” (page " + own.page + ").",
    citation: { chunkId: "page:" + own.id + ":" + own.page, policyId: own.id, policyName: own.name, pageStart: own.page, pageEnd: own.page } };
  const whose = args.peopleIds.length === 1 && args.selfIds.includes(args.peopleIds[0]) ? "your own" : "these";
  if (other) return { lead: "No — that figure is on " + (other.owners ?? []).join(" and ") + "’s " + other.name + ", not on " + whose + " policies.", detail: other.name + " — “" + other.line.replace(/[.;\s]+$/, "") + "” (page " + other.page + ").",
    citation: { chunkId: "page:" + other.id + ":" + other.page, policyId: other.id, policyName: other.name, pageStart: other.page, pageEnd: other.page } };
  const raw = [...args.question.matchAll(/(?:S\$|SGD\s?|\$)\s?(\d[\d,]*(?:\.\d+)?)\s*(k|m|mil|million)?\b/gi)].find((m) => Number(m[1].replace(/,/g, "")) * (/^k$/i.test(m[2] ?? "") ? 1000 : /^m/i.test(m[2] ?? "") ? 1_000_000 : 1) === figure)?.[0]?.trim();
  return { lead: "Your documents don’t show " + (raw ? "the " + raw + " you mentioned" : "that figure") + " for this. Here is what they do print:", detail: null, citation: null };
}
