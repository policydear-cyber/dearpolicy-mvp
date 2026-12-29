import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const cases = [
  { person:"Rowan Finch", tag:"Finch", amount:216000, age:61, page:1 },
  { person:"Mira Lake", tag:"Lake", amount:483000, age:69, page:2 },
] as const;

export async function schedule(pdfLib:typeof import("pdf-lib"), prefix:string, insurer:string, c:typeof cases[number]) {
  const { PDFDocument, StandardFonts } = pdfLib;
  const product = prefix+" Life "+c.tag, number = prefix+"-"+c.tag;
  const money = "S$"+c.amount.toLocaleString("en-US");
  const line = "Death sum assured: "+money+", until age "+c.age;
  const payload = {documentType:"Policy Schedule",documentRole:"personal_schedule",documentNotes:[],insurer,
    productName:product,productsMentioned:[],policyNumber:number,groupPolicyNumber:null,policyType:"Life",policyholder:null,
    personalCoverageConfirmed:true,startDate:"2025-01-01",renewalOrExpiryDate:null,
    insuredPeople:[{name:c.person,relationshipHint:null,coverages:[{category:"Death",productName:product,policyNumber:null,
      amount:c.amount,currency:"SGD",notes:null,sourcePage:c.page,evidenceText:line,evidenceVerified:false}]}],
    referenceCoverages:[],premium:{amount:null,currency:null,frequency:null},paymentRecords:[],keyExclusions:[],
    waitingPeriods:[],deductiblesAndCoinsurance:[],riders:[]};
  const control = Buffer.from(JSON.stringify(payload)).toString("base64");
  const authored = [
    ["Policy Schedule","SYNTHETIC TEST DOCUMENT - NOT A REAL POLICY","Issued by "+insurer,product,
      "Policy number: "+number,"Effective date: 2025-01-01","Life assured: "+c.person],
    ["Schedule of Benefits","Policy number: "+number,"Life assured: "+c.person],
  ];
  authored[c.page-1].push(line);
  authored[2-c.page].push("Synthetic extraction control block (test harness only)","DPTEST-EXTRACTION:",
    ...control.match(/.{1,80}/g)!,":DPTEST-END");
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
  authored.forEach((lines,i)=>{
    const page = doc.addPage([595,842]);
    lines.forEach((s,j)=>page.drawText(s,{x:48,y:790-j*18,size:9,font}));
    page.drawText("Page "+(i+1)+" of 2",{x:260,y:30,size:8,font});
  });
  const buffer = Buffer.from(await doc.save());
  return {...c,document:product+" · "+insurer,product,number,money,line,authored,buffer,hash:createHash("sha256").update(buffer).digest("hex")};
}
export type Schedule = Awaited<ReturnType<typeof schedule>>;

export function addedId(before:string[], after:string[]) {
  for(const ids of [before,after]){
    assert(ids.every(id=>typeof id==="string" && id.length>0));
    assert.equal(new Set(ids).size, ids.length);
  }
  assert(before.every(id=>after.includes(id)));
  const added = after.filter(id=>!before.includes(id));
  assert(added.length<=1);
  return added[0];
}

export function verifyPreview(d:Schedule, bytes:Buffer) {
  assert.equal(createHash("sha256").update(bytes).digest("hex"),d.hash);
  assert(bytes.equals(d.buffer));
}

export function verifyFact(d:Schedule,id:string,body:any) {
  assert.equal(body.status,"answer");
  assert.equal(body.facts.length,1);
  const f=body.facts[0];
  assert.deepEqual(f,{kind:"printed_limit",policyId:id,page:d.page,excerpt:d.line,amountText:d.money,document:d.document});
  assert.equal(typeof body.message,"string");
  assert(!/[0-9$€£¥]/.test(body.message));
  assert.deepEqual(Object.keys(body).sort(),["facts","message","status"]);
}
