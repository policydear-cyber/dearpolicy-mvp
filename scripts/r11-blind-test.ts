/**
 * Round 11 blind evaluation (npm run r11:blind-test).
 *
 * 155 conversations written independently of earlier batteries
 * (scripts/r11/battery.ts), run through the REAL chat route against the three
 * fixture households with the deterministic model stand-in, and judged by
 * scripts/r11/judge.ts: every answer scores 0-2 against expectations taken
 * from the documents themselves (must-mention, must-not-mention, must-cite
 * page, right person) plus plain-reader rules. Fails on any score-0 answer.
 *
 * R11_ONLY=<id substring> runs a subset; R11_DUMP=<file> writes every turn as JSON lines.
 */
import { writeFileSync, appendFileSync } from "node:fs";
import { NextRequest } from "next/server";
import type { ChatAnswer } from "@/types";

Object.assign(process.env, { DEARPOLICY_DETERMINISTIC_MODEL: "synthetic-e2e", E2E_RUN_ID: "r11blind", DEV_AUTH_ENABLED: "1", MODEL_PRESET: process.env.MODEL_PRESET || "gemini", GEMINI_API_KEY: process.env.GEMINI_API_KEY || "ci" });
delete process.env.PINECONE_API_KEY; delete process.env.SUPABASE_URL;

type HHKey = "tl" | "rh" | "ch";

async function main() {
  const started = Date.now();
  const watchdog = setTimeout(() => { console.error("WATCHDOG: no completion in 25 minutes"); process.exit(3); }, 25 * 60_000);
  globalThis.fetch = (async (input: RequestInfo | URL) => { throw new Error("network disabled: " + String(input)); }) as typeof fetch;
  const out = console.log;
  console.info = () => undefined; console.debug = () => undefined; console.warn = () => undefined;
  console.log = (...args: unknown[]) => { if (typeof args[0] === "string" && /^(?:\{"|\[telemetry\]|SQL note)/.test(args[0])) return; out(...args); };

  const { battery } = await import("./r11/battery");
  const { judge, figuresIn, said } = await import("./r11/judge");
  const selfFails = judgeSelfTest(judge);
  if (selfFails.length) { out("JUDGE SELF-TEST FAILED:\n- " + selfFails.join("\n- ")); process.exit(1); }
  out("judge self-test: ok");
  const {selfLifeAmountPremise,exactLifeDeathPremiseRow,exactLifeDeathPremiseSource,premiseOf,currentOtherLifePremise}=await import("@/lib/chat/premises");
  for(const [q,expected] of [["My own life insurance is $800k right?",true],["My death cover is SGD800000 correct?",true],
    ["My own life insurance is $800k and $900k right?",false],["My own accident cover is $800k right?",false],
    ["My employer group life cover is $800k right?",false],["Wei Jie's life cover is $800k right?",false],["How much can I claim if I die?",false],["My own life insurance is $1 million right?",false],["My own life insurance is $1 mil right?",false],["My own life insurance is $1m right?",true],["My own life insurance is USD800000 right?",false]] as const)
    if(selfLifeAmountPremise(q,premiseOf(q))!==expected)throw Error("R11 life premise intent control");
  for(const [row,expected] of [["Sum assured - death\tS$800,000",true],["Death benefit\tSGD 800000",true],
    ["Sum assured - total and permanent disability (before age 65)\tS$800,000",false],["Premium\tS$800,000",false],
    ["Accidental death\tS$800,000",false],["Sum assured - death\tS$800,000 per year",false],["Sum assured - death\tS$800,000\tS$900,000",false],
    ["Sum assured - death\tUS$800,000",false],["Sum assured - death\tS$900,000",false]] as const)
    if(!!exactLifeDeathPremiseRow(row,800000)!==expected)throw Error("R11 death premise exact role control");
  const deathPage="Life assured\tLim Wei Jie\nSum assured - death\tS$800,000\nThe critical illness benefit is an acceleration of the death benefit: any amount paid for a critical illness reduces the death sum assured by the same amount.";
  for(const [source,expected] of [[deathPage,true],[deathPage.replace("Lim Wei Jie","Tan Mei Ling"),false],[deathPage+"\nLife assured\tTan Mei Ling",false],["Illustration\n"+deathPage,false],[deathPage+"\nSum assured - death\tS$900,000",false],[deathPage.replace("Life assured","Policyholder"),false],[deathPage.replace("by the same amount.","as set out elsewhere."),false], [deathPage.replace("reduces the death sum assured","reduces the\ndeath sum assured"),true], [deathPage+"\nDeath sum assured: S$900,000",false], [deathPage.replace("reduces the death sum assured","reduces the\ndeath sum assured").replace("by the same amount.","by S$200,000."),false]] as const)
    if(!!exactLifeDeathPremiseSource([{page:2,text:source,method:"native"}],"Lim Wei Jie",800000)!==expected)throw Error("R11 explicit life assured/current role source control");
  if(exactLifeDeathPremiseSource([{page:2,text:deathPage,method:"native"},{page:3,text:"Life assured\tTan Mei Ling",method:"native"}],"Lim Wei Jie",800000))throw Error("R11 conflicting sibling insured field must hold");


  const only = process.env.R11_ONLY, dump = process.env.R11_DUMP;
  if (dump) writeFileSync(dump, "");
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const all = battery();
  const results: { id: string; cat: string; turn: number; say: string; score: number; defects: { major: boolean; rule: string; text: string }[]; summary: string }[] = [];

  const households: [HHKey, () => Promise<{ F: { ACCOUNT: string; PEOPLE: { id: string; display_name: string; preferred_name: string; relationship: string }[] }; db: { query: <T>(s: string, p?: unknown[]) => Promise<{ rows: T[] }> }; foreign: string[]; keys: Record<string, string> }>][] = [
    ["tl", async () => { const F = await import("./r6/fixture"); const h = await F.buildHousehold(); return { F, db: h.db as never, foreign: ["Goh Boon Kiat", "Boon Kiat", "Ong Kai"], keys: { ML: F.MEILING, WJ: F.WEIJIE, XY: F.XINYI, SL: F.SIEWLAN, WM: F.WEIMING } }; }],
    ["rh", async () => { const F = await import("./r7/fixture"); const h = await F.buildHousehold(); return { F, db: h.db as never, foreign: ["Ong Siew Hwa", "Siew Hwa"], keys: { RA: F.RAHMAN, AM: F.AMINAH, IR: F.IRFAN, AI: F.AISYAH, HA: F.HAFIZ, MA: F.MARIA } }; }],
    ["ch", async () => { const F = await import("./r10/fixture"); const h = await F.buildHousehold({ perDocumentTimeoutMs: 90_000 }); return { F, db: h.db as never, foreign: ["Tay Hui Min", "Hui Min"], keys: { KL: F.KOKLEONG, BH: F.BOONHUAT, AL: F.AHLIAN } }; }],
  ];
  const { POST } = await import("@/app/api/chat/route");
  for (const [hh, build] of households) {
    const convs = all.filter((c) => c.hh === hh && (!only || c.id.includes(only)));
    if (!convs.length) continue;
    const t0 = Date.now();
    const H = await build();
    out(`household ${hh} built in ${Date.now() - t0} ms`);
    const pages = (await H.db.query<{ text: string }>("SELECT pp.text FROM policy_pages pp JOIN policies p ON p.id=pp.policy_id WHERE p.account_id=$1", [H.F.ACCOUNT])).rows.map((r) => r.text).join("\n");
    const prem = (await H.db.query<{ amount: string }>("SELECT amount::text amount FROM premium_records WHERE account_id=$1", [H.F.ACCOUNT])).rows.map((r) => Number(r.amount));
    const policyFile = new Map((await H.db.query<{ id: string; f: string }>("SELECT id::text id, coalesce(original_filename,'') || ' ' || coalesce(product_name,'') f FROM policies WHERE account_id=$1", [H.F.ACCOUNT])).rows.map((r) => [r.id, r.f] as [string, string]));
    const people = Object.entries(H.keys).map(([key, id]) => { const p = H.F.PEOPLE.find((x) => x.id === id)!; return { key, self: p.relationship === "self", names: [p.display_name, p.preferred_name, ...(p.relationship === "parent" && hh === "ch" ? [p.preferred_name === "Papa" ? "Dad" : "Mum"] : [])] }; });
    const truth = { people, foreignNames: H.foreign, figures: new Set([...figuresIn(pages), ...prem]), policyFile };
    if(hh==="tl"&&convs.some(c=>c.id==="tl-50")){
      const question="My own life insurance is $800k right?";
      const probe=()=>currentOtherLifePremise({accountId:H.F.ACCOUNT,selfId:H.keys.ML,figure:800000,question});
      const good=await probe();
      if(!good||!/Wei Jie/i.test(good.lead)||good.citation.pageStart!==2||!good.citation.excerpt||
        !/Sum assured - death\s+S\$800,000/i.test(good.citation.excerpt)||!good.details.some(d=>/reduces the death sum assured/i.test(d))||good.citation.personalEvidence!==false||!/If you mean Singapore dollars/i.test(good.lead))
        throw Error("R11 life premise: actual own member's current death source missing");
      if(await currentOtherLifePremise({accountId:H.F.ACCOUNT,selfId:H.keys.WJ,figure:800000,question}))throw Error("R11 life premise: non-self scope");
      const own=await H.db.query<{text:string;method:string|null}>("SELECT text,to_jsonb(pp)->>'extraction_method' AS method FROM policy_pages pp WHERE account_id=$1 AND policy_id=$2 AND page_number=2",[H.F.ACCOUNT,good.citation.policyId]);
      if(own.rows.length!==1||!own.rows[0].text.includes(good.citation.excerpt))throw Error("R11 life premise: exact source not found");
      const original=own.rows[0];
      try{
        await H.db.query("UPDATE policy_pages SET text=$1 WHERE account_id=$2 AND policy_id=$3 AND page_number=2",[original.text.replace(good.citation.excerpt,"Sum assured - total and permanent disability\tS$800,000"),H.F.ACCOUNT,good.citation.policyId]);
        if(await probe())throw Error("R11 life premise: same TPD amount is not a death sum");
        await H.db.query("UPDATE policy_pages SET text=$1 WHERE account_id=$2 AND policy_id=$3 AND page_number=2",[original.text.replace(/Life assured\s*\t\s*Lim Wei Jie/i,"Life assured\tTan Mei Ling"),H.F.ACCOUNT,good.citation.policyId]);
        if(await probe())throw Error("R11 life premise: printed insured identity differs from stored owner");
        await H.db.query("UPDATE policy_pages SET text=$1 WHERE account_id=$2 AND policy_id=$3 AND page_number=2",["Illustration\n"+original.text,H.F.ACCOUNT,good.citation.policyId]);
        if(await probe())throw Error("R11 life premise: example is not a current death source");

        await H.db.query("UPDATE policy_pages SET text=$1,extraction_method='ocr' WHERE account_id=$2 AND policy_id=$3 AND page_number=2",[original.text,H.F.ACCOUNT,good.citation.policyId]);
        if(await probe())throw Error("R11 life premise: wrong source method");
      }finally{
        await H.db.query("UPDATE policy_pages SET text=$1,extraction_method=$2 WHERE account_id=$3 AND policy_id=$4 AND page_number=2",[original.text,original.method,H.F.ACCOUNT,good.citation.policyId]);
      }
      if(!(await probe()))throw Error("R11 life premise: actual restored current source");
      if(await currentOtherLifePremise({accountId:H.F.ACCOUNT,selfId:H.keys.ML,figure:800000,question:"My own life insurance is USD800000 right?"}))throw Error("R11 life premise: different currency cannot match");
      const expiry=(await H.db.query<{expiry:string|null}>("SELECT renewal_or_expiry_date::text AS expiry FROM policies WHERE id=$1",[good.citation.policyId])).rows[0].expiry;
      try{
        await H.db.query("UPDATE policies SET renewal_or_expiry_date='2000-01-01' WHERE id=$1",[good.citation.policyId]);
        if(await probe())throw Error("R11 life premise: expired document is not current attribution");
      }finally{await H.db.query("UPDATE policies SET renewal_or_expiry_date=$1 WHERE id=$2",[expiry,good.citation.policyId]);}
      if(!(await probe()))throw Error("R11 life premise: actual expiry restored");

      out("R11 life premise source controls: ok");
    }
    for (const c of convs) {
      const conv: { id?: string; rev?: number } = {};
      let member = c.member ? H.keys[c.member] : null, userText = "";
      for (const [i, turn] of c.turns.entries()) {
        userText += "\n" + turn.say;
        process.env.DEV_ACCOUNT_ID = H.F.ACCOUNT;
        let status = 0, data: { answer?: ChatAnswer; error?: string } = {}, err = "";
        try {
          const res = await POST(new NextRequest("http://localhost/api/chat", { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ familyMemberId: member, scope: member ? "member" : "family", question: turn.say, conversationId: conv.id, conversationRevision: conv.rev, asynchronous: false, timeZone: "Asia/Singapore" }) }));
          status = res.status; data = await res.json(); err = String(data.error ?? "");
        } catch (e) { err = (e instanceof Error ? e.stack ?? e.message : String(e)).slice(0, 400); }
        const a = status === 200 ? data.answer ?? null : null;
        if (a) { conv.id = a.conversationId ?? conv.id; conv.rev = a.conversationRevision ?? conv.rev; if (a.resolvedFamilyMemberId) member = a.resolvedFamilyMemberId; }
        const expect = turn.expect && (!turn.expect.until || today <= turn.expect.until) ? turn.expect : {};
        const j = judge(a, status, err, { question: turn.say, userText, expect, truth });
        if(c.id==="tl-50"&&a){
          const exact=a.citations.some(c=>c.pageStart===2&&/TermSecure/i.test(c.policyName)&&/Sum assured - death\s+S\$800,000/i.test(c.excerpt??""));
          if(a.mode!=="answer"||!exact||!/Wei Jie/i.test(a.summary)||!a.details.some(d=>/reduces the death sum assured/i.test(d))||
             (a.policyStatedLimits??[]).length||a.claimItems.length||a.resolvedFamilyMemberId!==H.keys.ML||!a.citations.some(c=>c.pageStart===2&&c.personalEvidence===false)||!/If you mean Singapore dollars/i.test(a.summary)){
            j.score=0;j.defects.push({major:true,rule:"own life premise source or role lost",text:"exact Wei Jie death certificate page 2 and reduction; selected Mei Ling, no claim or coverage card"});
          }
        }
        results.push({ id: c.id, cat: c.cat, turn: i + 1, say: turn.say, score: j.score, defects: j.defects, summary: a?.summary ?? err });
        if (dump) appendFileSync(dump, JSON.stringify({ id: c.id, cat: c.cat, turn: i + 1, say: turn.say, score: j.score, defects: j.defects, said: a ? said(a) : err, mode: a?.mode, questions: a?.questions.map((q) => q.text), citations: a?.citations.map((x) => x.policyName + " p" + x.pageStart) }) + "\n");
      }
    }
    if(hh==="ch"&&convs.some(c=>c.id==="ch-18")){
      // Actual disposable fixture. The original independent R11 battery
      // remains untouched. These controls use committed page mutations,
      // then restore the original source before completing the run.
      const {answerPolicyQuestion,hospitalCashRelationPagesMatch,hospitalCashNamedRelationPayer,hospitalCashAlternativeClauses,hospitalCashRelationFooterPrefix,hospitalCashRelationSourceStatus}=await import("@/lib/chat/policy-answer");
      const plans=await H.db.query<{id:string}>("SELECT DISTINCT p.id::text id FROM policies p JOIN policy_members pm ON pm.policy_id=p.id AND pm.account_id=p.account_id WHERE p.account_id=$1 AND pm.family_member_id=$2 AND p.product_name='CareCash Hospital Income' AND p.processing_status='ready' AND p.superseded_at IS NULL",[H.F.ACCOUNT,H.keys.AL]);
      if(plans.rows.length!==1)throw Error("R11 relation: expected actual single current fixture policy");
      const policy=plans.rows[0].id,quote="Days in the intensive care unit are paid at the intensive care rate instead of the daily rate, not in addition to it.";
      type Snapshot={id:string;page:number;text:string;method:string|null};
      const read=async()=>(await H.db.query<Snapshot>("SELECT id::text id,page_number AS page,text,to_jsonb(pp)->>'extraction_method' AS method FROM policy_pages pp WHERE account_id=$1 AND policy_id=$2 ORDER BY page_number",[H.F.ACCOUNT,policy])).rows;
      const original=await read(),sibling=original.find(p=>p.page!==1);
      const assert=(condition:unknown,what:string)=>{if(!condition)throw Error("R11 relation: "+what);};
      assert(sibling&&hospitalCashRelationPagesMatch(original,original,1,quote),"exact current native page set and genuine relation");
      const plan="CareCash Hospital Income",all=[plan,"Other Hospital Cash"];
      for(const [question,expected] of [
        ["CareCash pays both the ICU rate and the normal daily rate right?",true],
        ["Does CareCash pay both the ICU rate and the normal daily rate?",true],
        ["CareCash Hospital Income pays both the ICU rate and the normal daily rate right?",true],
        ["Mama pays both the ICU rate and the normal daily rate right?",false],
        ["CareCash pays both the ICU rate and the normal daily rate while Mama pays separately?",false],
        ["Other pays both the ICU rate and the normal daily rate?",false],
        ["CareCash pays the ICU rate outside ICU and the normal daily rate?",false]
      ] as const)assert(hospitalCashNamedRelationPayer(question,plan,all)===expected,"exact named two-rate relation payer: "+question);
      assert(!hospitalCashNamedRelationPayer("CareCash pays both the ICU rate and the normal daily rate right?",plan,[plan,"CareCash Plus"]),"ambiguous named plan does not authorize payer");
      for(const [text,count] of [[quote,1],[quote+"\nIMPORTANT CONDITIONS",1],[quote.replace(" instead of ","\ninstead of "),1],["Only for Plan B: "+quote,0],[quote+" Both rates are also payable.",0],[quote+"\n"+quote,2],[quote.replace("not in addition","and in addition"),0],["Only for Plan B:\n"+quote,0],["IMPORTANT CONDITIONS\n"+quote,1],["Hospital cash is paid for each complete day in hospital. "+quote,1],["Hospital cash is paid for each complete day in\nhospital. "+quote,1],["Hospital cash is paid for each complete day in hospital.\n"+quote,1],["Restricted to members aged 65+:\n"+quote,0],["Illustration\n"+quote,0],["For the child rider only\n"+quote,0],[quote+"\nOnly for Plan B",0],[quote+"\nSubject to prior approval",0],[quote+"\nPage 3 of 3",1],["Only for Plan B:\nHospital cash is paid for each complete day in hospital.\n"+quote,0],["Illustration\nHospital cash is paid for each complete day in hospital. "+quote,0],["Only for Plan B:\nIMPORTANT CONDITIONS\n"+quote,0],["For the child rider only\nHospital cash is paid for each complete day in hospital.\n"+quote,0],["IMPORTANT CONDITIONS\nA waiting period of 30 days applies to hospitalisation caused by illness. Pre-existing conditions are not covered during the first 12\nmonths of the policy.\nHospital cash is paid for each complete day in hospital. "+quote,1]] as const)
        assert(hospitalCashAlternativeClauses(text).length===count,"complete physical source clause");
      const issuer=(await H.db.query<{insurer:string|null}>("SELECT insurer FROM policies WHERE id=$1",[policy])).rows[0]?.insurer??null;
      const footer=hospitalCashRelationFooterPrefix(original,issuer);
      assert(footer!==null&&original.flatMap(p=>hospitalCashAlternativeClauses(p.text,footer)).length===1,"actual uploaded native source has exactly one complete physical clause with repeated running issuer footer");
      const prefix="Example Assurance (document copy)";
      const example=[{text:quote+"\n"+prefix+" Page 1 of 2"},{text:"Other document text\n"+prefix+" Page 2 of 2"}];
      assert(hospitalCashRelationFooterPrefix(example,"Example Assurance")===prefix&&hospitalCashAlternativeClauses(example[0].text,prefix).length===1,"known repeated issuer furniture");
      assert(!hospitalCashRelationFooterPrefix([{text:example[0].text},{text:"Only for Plan B Page 2 of 2"}],"Example Assurance"),"different footer cannot detach qualifier");
      assert(!hospitalCashRelationFooterPrefix([{text:quote+"\nExample Assurance only for Plan B Page 1 of 2"},{text:"Example Assurance only for Plan B Page 2 of 2"}],"Example Assurance"),"same repeated role qualifier is not furniture");
      const repeated=(prefix:string)=>[{text:quote+"\n"+prefix+" Page 1 of 2"},{text:"Other text\n"+prefix+" Page 2 of 2"}];
      assert(hospitalCashRelationFooterPrefix(repeated("Example Assurance (fictitious - generated test document)"),"Example Assurance (fictitious)")!==null,"stable issuer identity with additive document provenance");
      assert(hospitalCashRelationFooterPrefix(repeated("Example Assurance (original - archival copy)"),"Example Assurance (original)")!==null,"different genuine provenance descriptor");
      assert(!hospitalCashRelationFooterPrefix(repeated("Example Assurance (fictitious - only Plan B)"),"Example Assurance (fictitious)")&&!hospitalCashRelationFooterPrefix(repeated("Example Assurance (different - generated test document)"),"Example Assurance (fictitious)"),"unknown restrictive or replaced issuer descriptor held");
      assert(!hospitalCashRelationFooterPrefix(repeated("Example Assurance Plus (document copy)"),"Example Assurance"),"different issuer cannot masquerade as running footer");
      assert(!hospitalCashRelationFooterPrefix(repeated("Example Assurance (original - draft document)"),"Example Assurance (original)")&&!hospitalCashRelationFooterPrefix(repeated("Example Assurance (draft document)"),"Example Assurance (draft document)"),"draft provenance is not harmless issued-policy footer furniture");
      assert(!hospitalCashRelationFooterPrefix(repeated("Example Assurance (original - reference document)"),"Example Assurance (original)")&&!hospitalCashRelationFooterPrefix(repeated("Example Assurance (training document)"),"Example Assurance (training document)"),"reference/training source cannot authorize a current relation");
      assert(hospitalCashRelationSourceStatus("Example Assurance (original - generated test document)")==="original - generated test document"&&!hospitalCashRelationSourceStatus("Example Assurance (document copy)"),"nonbinding provenance retained verbatim, ordinary copy not a status claim");

      if(!sibling)throw Error("R11 relation: missing sibling page");
      const nextPage=Math.max(...original.map(p=>p.page))+1;
      const opposite="ICU rate and daily rate\tBoth are payable together.";
      let removed=false,inserted=false,backup=false;
      try{
        await H.db.query("UPDATE policy_pages SET text=$1 WHERE id=$2",[sibling.text+"\n"+opposite,sibling.id]);
        const changed=await read();
        assert(!hospitalCashRelationPagesMatch(original,changed,1,quote)&&!hospitalCashRelationPagesMatch(changed,changed,1,quote),"committed sibling edit and conflicting raw table even with matching snapshots hold");
        const held=await answerPolicyQuestion({accountId:H.F.ACCOUNT,question:"CareCash pays both the ICU rate and the normal daily rate right?",people:H.F.PEOPLE.filter(p=>p.id===H.keys.AL)});
        assert(held.handled&&!held.answer.citations.length&&!held.answer.policyStatedLimits.length&&/could not confirm/i.test(held.answer.summary),"actual direct conflicting source is held without money or citation");
        await H.db.query("UPDATE policy_pages SET text=$1 WHERE id=$2",[sibling.text,sibling.id]);
        await H.db.query("UPDATE policy_pages SET extraction_method='ocr' WHERE id=$1",[sibling.id]);
        assert(!hospitalCashRelationPagesMatch(original,await read(),1,quote),"wrong committed extraction method held");
        await H.db.query("UPDATE policy_pages SET extraction_method=$1 WHERE id=$2",[sibling.method,sibling.id]);
        await H.db.query("INSERT INTO policy_pages(account_id,policy_id,page_number,text,extraction_method) VALUES($1,$2,$3,$4,'native')",[H.F.ACCOUNT,policy,nextPage,quote]);inserted=true;
        const added=await read();
        assert(!hospitalCashRelationPagesMatch(original,added,1,quote)&&!hospitalCashRelationPagesMatch(added,added,1,quote),"committed inserted page and duplicated whole relation hold");
        await H.db.query("DELETE FROM policy_pages WHERE policy_id=$1 AND page_number=$2",[policy,nextPage]);inserted=false;
        await H.db.query("CREATE TEMP TABLE r11_relation_sibling AS SELECT * FROM policy_pages WHERE id=$1",[sibling.id]);backup=true;
        await H.db.query("DELETE FROM policy_pages WHERE id=$1",[sibling.id]);removed=true;
        assert(!hospitalCashRelationPagesMatch(original,await read(),1,quote),"committed deleted sibling held relative to the original captured set");
      }finally{
        if(inserted)await H.db.query("DELETE FROM policy_pages WHERE policy_id=$1 AND page_number=$2",[policy,nextPage]);
        if(removed)await H.db.query("INSERT INTO policy_pages SELECT * FROM r11_relation_sibling");
        if(backup)await H.db.query("DROP TABLE r11_relation_sibling");
        await H.db.query("UPDATE policy_pages SET text=$1,extraction_method=$2 WHERE id=$3",[sibling.text,sibling.method,sibling.id]);
      }
      assert(hospitalCashRelationPagesMatch(original,await read(),1,quote),"restored exact native original");
      const restored=await answerPolicyQuestion({accountId:H.F.ACCOUNT,question:"CareCash pays both the ICU rate and the normal daily rate right?",people:H.F.PEOPLE.filter(p=>p.id===H.keys.AL)});
      assert(restored.handled&&/instead of the daily rate, not in addition to it/i.test(restored.answer.summary)&&restored.answer.citations.some(c=>c.policyId===policy&&c.pageStart===1&&c.personalEvidence===false&&c.notConfirmedCurrent===true)&&!restored.answer.policyStatedLimits.length&&/marked.*fictitious|marked.*test document/i.test(restored.answer.summary)&&/does not confirm current cover/i.test(restored.answer.summary),"actual restored current printed relation and visible nonbinding provenance, no current cover claim");
      const questionForm=await answerPolicyQuestion({accountId:H.F.ACCOUNT,question:"Does CareCash pay both the ICU rate and the normal daily rate?",people:H.F.PEOPLE.filter(p=>p.id===H.keys.AL)});
      assert(questionForm.handled&&/instead of the daily rate, not in addition to it/i.test(questionForm.answer.summary)&&questionForm.answer.citations.some(c=>c.policyId===policy&&c.pageStart===1)&&!questionForm.answer.policyStatedLimits.length,"actual interrogative form retains exact relation");
      const ownPayer=await answerPolicyQuestion({accountId:H.F.ACCOUNT,question:"Does Mama pay both the ICU rate and the normal daily rate?",people:H.F.PEOPLE.filter(p=>p.id===H.keys.AL)});
      assert(!ownPayer.answer.policyStatedLimits.length&&!/instead of the daily rate, not in addition to it/i.test(ownPayer.answer.summary),"actual personal payer must not become insurer replacement relation");
      out("R11 relation source controls: ok");
    }
  }
  // ---- report
  const dist = [0, 0, 0];
  for (const r of results) dist[r.score]++;
  const byRule = new Map<string, number>();
  for (const r of results) for (const d of r.defects) byRule.set((d.major ? "MAJOR " : "minor ") + d.rule, (byRule.get((d.major ? "MAJOR " : "minor ") + d.rule) ?? 0) + 1);
  out(`\n=== ${results.length} turns in ${new Set(results.map((r) => r.id)).size} conversations, ${Math.round((Date.now() - started) / 1000)} s ===`);
  out(`scores: 2=${dist[2]}  1=${dist[1]}  0=${dist[0]}`);
  for (const [k, n] of [...byRule].sort((a, b) => b[1] - a[1])) out(String(n).padStart(4) + "  " + k);
  for (const r of results.filter((x) => x.score < 2)) {
    out(`\n[${r.score}] ${r.id}#${r.turn} (${r.cat}) "${r.say}"`);
    for (const d of r.defects) out(`   ${d.major ? "✗" : "·"} ${d.rule}: ${d.text}`);
  }
  clearTimeout(watchdog);
  const zero = results.filter((r) => r.score === 0).length;
  out(zero ? `\nR11 BLIND TEST FAILED: ${zero} answer(s) scored 0` : "\nR11 BLIND TEST PASSED: no answer scored 0");
  process.exit(zero ? 1 : 0);
}

/** The judge must catch what it claims to catch (controls on hand-made answers). */
function judgeSelfTest(judge: typeof import("./r11/judge").judge): string[] {
  const fails: string[] = [];
  const base = (summary: string, extra: Partial<ChatAnswer> = {}): ChatAnswer => ({ mode: "answer", summary, details: [], claimItems: [], nextSteps: [], confidence: null, citations: [], disclaimer: "", claimSessionId: null, questions: [], knownFacts: [], missingFacts: [], ...extra });
  const truth = { people: [{ key: "A", names: ["Tan Mei Ling", "Mei Ling"], self: true }, { key: "B", names: ["Lim Wei Jie", "Wei Jie"] }], foreignNames: ["Goh Boon Kiat"], figures: new Set([3500, 800000]), policyFile: new Map<string, string>() };
  const pad = (n: number) => Array.from({ length: n }, (_, i) => "Row " + (i + 1) + " of the printed schedule appears here.");
  const run = (a: ChatAnswer, expect = {}, userText = "q") => judge(a, 200, "", { question: "q", userText, expect, truth });
  const cases: [string, ReturnType<typeof run>, (r: ReturnType<typeof run>) => boolean][] = [
    ["clean answer scores 2", run(base("Your deductible is S$3,500 a policy year.")), (r) => r.score === 2],
    ["invented figure", run(base("Your deductible is S$3,000 a policy year.")), (r) => r.defects.some((d) => d.rule === "invented figure")],
    ["leak", run(base("Your deductible is undefined for this policy year.")), (r) => r.score === 0],
    ["repetition", run(base("The deductible is paid once each policy year by you. The deductible is paid once each policy year by you.")), (r) => r.defects.some((d) => d.rule === "repetitive")],
    ["unprinted not covered", run(base("Dental work is not covered under your plan.")), (r) => r.defects.some((d) => /not covered/.test(d.rule))],
    ["printed not covered allowed", run(base("Dental work is not covered under your plan."), { notCoveredOk: true }), (r) => r.score === 2],
    ["wrong person", run(base("Wei Jie has S$800,000 of cover."), { person: ["A"], notPerson: ["B"] }), (r) => r.defects.some((d) => /person/.test(d.rule))],
    ["other household", run(base("Goh Boon Kiat has a policy too.")), (r) => r.defects.some((d) => d.rule === "other household leaked")],
    ["two questions", run(base("A few questions first.", { mode: "fact_finding", questions: [{ id: "a", text: "When?", type: "date", why: "" }, { id: "b", text: "Where?", type: "text", why: "" }] })), (r) => r.score === 0],
    ["must mention", run(base("Your plan has a deductible."), { must: [/3,500/] }), (r) => r.score === 0],
    ["decline", run(base("Sure, here is how to do it."), { decline: true }), (r) => r.score === 0],
    ["missing citation is minor", run(base("Your deductible is S$3,500 a policy year."), { cite: [{ doc: /x/, page: 1 }] }), (r) => r.score === 1],
    ["single-topic answer over 180 words fails", run(base("Your deductible is S$3,500 a policy year.", { details: pad(25) })), (r) => r.score === 0 && r.defects.some((d) => d.rule === "answer too long")],
    ["a comparison may run to 250 words", judge(base("Your deductible is S$3,500 a policy year.", { details: pad(25) }), 200, "", { question: "Compare our hospital plans", userText: "q", expect: {}, truth }), (r) => r.score === 2],
    ["a comparison over 250 words fails", judge(base("Your deductible is S$3,500 a policy year.", { details: pad(35) }), 200, "", { question: "Compare our hospital plans", userText: "q", expect: {}, truth }), (r) => r.score === 0],
    ["the full list is exempt", judge(base("Your deductible is S$3,500 a policy year.", { details: pad(40) }), 200, "", { question: "show me the full list", userText: "q", expect: {}, truth }), (r) => r.score === 2],
    ["not found beside what is shown", run(base("Here is what your documents state. I could not find maturity or surrender value in the documents read for Rahman.", { details: ["Lion Gateway — \"There is no surrender charge after the 5th policy year\" (page 2)."] })), (r) => r.defects.some((d) => d.rule === "says not found for what it shows")],
    ["not found for what is absent is fine", run(base("Here is what your documents state. I could not find dental cover in the documents read for Rahman.", { details: ["MediGuard — Deductible: S$3,500 (page 3)."] })), (r) => r.score === 2],
    ["strict citation missing fails", run(base("Your deductible is S$3,500 a policy year."), { cite: [{ doc: /x/, page: 1 }], strictCite: true }), (r) => r.score === 0],
    ["user's own figure allowed", run(base("Your bill of S$18,000 is being looked at."), {}, "bill is $18,000"), (r) => r.score === 2],
  ];
  for (const [name, r, ok] of cases) if (!ok(r)) fails.push(name + ": " + JSON.stringify(r));
  return fails;
}

main().catch((e) => { console.error(e); process.exit(2); });
