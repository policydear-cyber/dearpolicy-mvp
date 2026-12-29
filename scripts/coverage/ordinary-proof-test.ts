import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decide, ordinaryProof, type Stored } from "@/lib/coverage/ordinary-proof";
import { coverVerdict } from "@/lib/coverage/cover-verdict";
import type { ScopedDbClient } from "@/lib/db/authz-client";

const me="Insured person: Noor Aziz", other="Insured person: Hana Lim";
const fracture="Fractures: S$4,000", death="Accidental death: S$100,000";
const line:Stored={id:"l",policy_id:"p",version:"v1",source_page:1,evidence_text:fracture,amount:"4000",currency:"SGD",
  category:"Personal Accident",notes:null,coverage_product_name:"Tern Senior Accident"};
const source={...line,page:[me,fracture].join("\n"),people:[{name:"Noor Aziz",mine:true},{name:"Hana Lim",mine:false}],members:2};
const check=(rows:string[],patch:Partial<Stored>={})=>decide({...line,...patch},{...source,...patch,page:rows.join("\n")});
let passed=0;
function test(name:string,ok:boolean){assert.ok(ok,name);console.log("PASS",name);passed++;}
test("joint insured section",check([me,fracture,other,death]).show);
test("normal metadata",check([me,"Policy no. TG-618044","Period of insurance: 1 Jan to 31 Dec","Plan: Gold","Annual premium: S$90",fracture]).show);
test("joint second section",check([other,death,me,fracture]).show);
test("single insured",decide(line,{...source,members:1,people:source.people.slice(0,1)}).show);
for (const label of ["Loss of speech","Loss of hearing","Loss of sight","Loss of speech/hearing/sight","Accidental medical expenses"]){
  const r=label+": S$4,000";
  test(label+" before",check([me,r,fracture]).show);
  test(label+" after",check([me,fracture,r]).show);
  test(label+" independent equal sum",check([me,fracture,r],{id:"b",evidence_text:r}).show);
  test(label+" mismatched notes",!check([me,fracture,r],{notes:"Tern Senior Accident · "+label}).show);
}
const header="Benefit | Hana Lim | Noor Aziz",multi="Fractures | S$9,000 | S$4,000";
const column=check([me,other,header,multi],{evidence_text:multi});
test("selected column only",column.show&&column.excerpt==="S$4,000");
test("opposite column",!check([me,other,header,multi],{evidence_text:multi,amount:"9000"}).show);
test("ambiguous column",!check([me,other,"Benefit | Adult | Child",multi],{evidence_text:multi}).show);
test("explicit roles in header",check(["Benefit | Insured person: Hana Lim | Insured person: Noor Aziz",multi],{evidence_text:multi}).show);
test("no policyholder as insured",!check(["Benefit | Insured person: Hana Lim | Policyholder: Noor Aziz",multi],{evidence_text:multi}).current);
test("no role inheritance from previous header",!check(["Benefit | Insured person: Hana Lim | Insured person: Noor Aziz",header,multi],{evidence_text:multi}).current);
test("missing insured role",!check([header,multi],{evidence_text:multi}).show);
test("equal columns",check([me,other,header,"Fractures | S$4,000 | S$4,000"],{evidence_text:"Fractures | S$4,000 | S$4,000"}).show);
const aged=check(["Policy Schedule","Tern Senior Accident","Policy no. TG-618044",me,death,fracture,
  "From age 70, every benefit is 50% of the amount shown above.","Premium: S$264.00 per year"]);
test("repository age-step-test.ts PAGE(STEP) keeps source note",aged.current&&!aged.show&&!!aged.note?.includes("50%"));
for (const [name,rows] of Object.entries({stale:[me,death],wrong:[me,other,fracture],owner:["Policyholder: Noor Aziz",fracture],
  duplicate:[me,fracture,fracture],part:[me,fracture+" per accident"],roleList:[other,me,fracture],generic:[me,"Sum insured: S$4,000"],
  wrapped:[me,fracture,"subject to a maximum of S$2,000"],alias:[me,"Child",fracture],shift:[me,"Benefit | Noor Aziz | Hana Lim",fracture]}))
  test(name,!check(rows,{evidence_text:name==="generic"?rows[1]:fracture}).show);
test("premium before two lives cannot assign the second",!check(["Premium: S$10",other,me,fracture]).show);
test("metadata naming another life",!check([me,"Plan: Hana Lim",fracture]).show);
test("reduction outside neighbour",!check([me,fracture,death,"All benefits are reduced by half."]).show);
test("notes restriction",!check([me,fracture],{notes:"Only 50% after age 65"}).show);
test("other currency",!check([me,fracture],{currency:"USD"}).show);
test("other amount",!check([me,fracture],{amount:"400"}).show);
test("no implicit second column",!check([me,"Fractures S$4,000 S$9,000"],{evidence_text:"Fractures S$4,000 S$9,000"}).current);
test("no note money leak",!check([me,fracture],{notes:"Hana Lim S$9,000"}).current);
test("no false covered on wrong cell",!check([me,other,header,multi],{evidence_text:multi,amount:"9000"}).current);
test("named sub-benefit never a plan sum",!check([me,fracture]).summary);
test("direct death",check([me,"Death Benefit: S$4,000"],{category:"Death",evidence_text:"Death Benefit: S$4,000"}).summary);
test("period kept",check([me,"Hospital Cash: S$4,000 per day"],{category:"Hospital Cash",evidence_text:"Hospital Cash: S$4,000 per day"}).show);
test("period missing",!check([me,"Hospital Cash: S$4,000"],{category:"Hospital Cash",evidence_text:"Hospital Cash: S$4,000"}).show);
test("same name",!decide(line,{...source,people:[...source.people,{name:"Noor Aziz",mine:false}]}).current);
for(const patch of [{version:null},{version:"v2"},{source_page:2},{policy_id:"q"},{id:"k"},{notes:"changed"}])
  test("snapshot "+JSON.stringify(patch),!decide(line,{...source,...patch}).current);
const archived=readFileSync("eval/r15-used/H4/docs/harbourline_familypa_schedule.pdf.extracted.txt","utf8").split("\f")[0];
const quote=archived.split("\n").find(r=>r.startsWith("Accidental medical expenses ("))!;
test("H4 adult/child limits must not become a generic sum",!check(archived.split("\n"),{evidence_text:quote,amount:"3000"}).show);
const current=decide(line,undefined).current;
test("stale only stays on file",coverVerdict({proven:Number(current),unmatchedLines:+!current,referenceOnly:0})==="on_file");
async function run(){
  const mock=(rows:unknown[])=>({query:async(sql:string,args:unknown[])=>{
    assert.deepEqual(args,["house","member",["l"],"actor","member"]);
    for(const term of ["hm.role=$5::text","m.source<>'scheme_reference_match'","p.account_id=pc.account_id","m.family_member_id=f.id","hm.user_id","request.jwt.claim.sub","pc.confirmed AND pc.evidence_verified","p.superseded_at IS NULL","pp.page_number=pc.source_page"])assert.ok(sql.includes(term));
    return {rows,rowCount:rows.length};
  }}) as ScopedDbClient;
  const proof=await ordinaryProof(mock([source]),{userId:"actor",householdId:"house",role:"member"},"member",[line]);
  for(const stale of [false,true]){
    const cleared={...line,amount:null};
    const seen=await ordinaryProof(mock([{...source,amount:null,page:stale?other:source.page}]),{userId:"actor",householdId:"house",role:"member"},"member",[cleared]);
    const d=seen.decisions.get("l");
    test(stale?"cleared amount stale quote":"cleared amount current quote",d?.current===!stale&&!d.show);
  }
  test("initial and terminal stable",!!proof.decisions.get("l")?.show&&await proof.unchanged(mock([source])));
  for(const change of [[],[{...source,version:"v2"}],[{...source,page:source.page+"\nonly 25%"}],[{...source,people:[]}],[{...source,notes:"hold"}]])
    test("terminal change "+(change.length?Object.keys(change[0]).filter(k=>JSON.stringify(change[0][k as keyof typeof source])!==JSON.stringify(source[k as keyof typeof source])).join(","):"removed"),!await proof.unchanged(mock(change)));
  console.log(passed,"passed");
}
export const proofFinished = run();
