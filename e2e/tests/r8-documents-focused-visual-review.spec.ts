/** Preview-only synthetic Documents focused viewport/card screenshots; no full-page claim; no real files, login, network or writes.
 * Existing r8 localhost app + synthetic route fixtures. Baseline version differs only in EXPECTED_LAYOUT. The original full-page spec is separate and unchanged.
 */
import { writeFileSync } from "node:fs";
import { test, expect, devices, type Route } from "@playwright/test";
import { DOCUMENT_READ_IN_PART_MESSAGE, DOCUMENT_READ_IN_PART_FINAL_MESSAGE, unreadablePagesNote, notReadPagesNote } from "@/lib/documents/processing-errors";

const EXPECTED_LAYOUT = "candidate" as "baseline" | "candidate";
const baseURL = new URL(process.env.E2E_R8_BASE_URL ?? "http://localhost:3200");
if (!["localhost","127.0.0.1"].includes(baseURL.hostname)||baseURL.protocol!=="http:")throw new Error("Synthetic preview must use localhost");
const family=[{id:"m1",display_name:"Alex Tan",relationship:"self",policy_count:6}];
const doc=(n:number,name:string,message:string|null,more:Record<string,unknown>={})=>({id:"11111111-0000-4000-8000-"+String(n).padStart(12,"0"),product_name:name,original_filename:"synthetic-"+n+".pdf",insurer:"Harbourline",policy_number:null,group_policy_number:null,policy_type:null,document_role:"certificate",personal_coverage_confirmed:true,document_authority:90,document_authority_label:null,needs_review:false,review_reason:null,processing_status:"ready",processing_stage:"ready",processing_progress:100,processing_message:message,quarantine_status:"scan_clean",scan_result_detail:null,page_count:8,processing_error:null,created_at:"2026-10-20T00:00:00Z",linked_people:[{id:"m1",name:"Alex Tan",source:"upload"}],detected_people:[],tier_options:[],named_tiers:[],...more});
const library=[
  doc(1,"Hospital policy","Read in part. 2 cover amounts could not be checked word for word against the document's pages, so they are not shown as confirmed."),
  doc(2,"Family accident policy","Ready. "+unreadablePagesNote([4])),
  doc(3,"Life cover",DOCUMENT_READ_IN_PART_MESSAGE),
  doc(4,"Critical illness policy",DOCUMENT_READ_IN_PART_FINAL_MESSAGE),
  doc(5,"Travel policy","Ready. "+notReadPagesNote([2,5])),
  doc(6,"Home policy","Ready."),
];
const baseline=["Some amounts not used","Some pages not read","Not fully read","Not fully read","Some pages not read","Ready"];
const candidate=["Details to check","Pages to check","Cover to check","Details to check","Pages to check","Ready"];
const json=(r:Route,body:unknown,status=200)=>r.fulfill({status,contentType:"application/json",body:JSON.stringify(body)});
for(const role of ["owner","member"] as const)for(const [width,height] of [[390,844],[1440,900]])test("Synthetic Documents focused visual review "+role+" "+width,async({browser},info)=>{
  const context=await browser.newContext({...(width<600?devices["Pixel 5"]:{}),viewport:{width,height},deviceScaleFactor:1,reducedMotion:"reduce",serviceWorkers:"block",baseURL:baseURL.origin});
  const page=await context.newPage(),external:string[]=[],mutations:string[]=[],unknownGet:string[]=[],pageErrors:string[]=[];
  page.on("pageerror",e=>pageErrors.push(e.message));
  await context.route("**/*",async r=>{
    const req=r.request(),u=new URL(req.url());
    if(u.origin!==baseURL.origin&&u.protocol!=="data:"&&u.protocol!=="blob:"){external.push(u.origin);return r.abort();}
    if(!u.pathname.startsWith("/api/"))return r.continue();
    if(req.method()!=="GET"){mutations.push(req.method()+" "+u.pathname);return json(r,{error:"Synthetic preview refuses mutations"},403);}
    if(u.pathname==="/api/household")return json(r,{activeHouseholdId:"h1",activeHouseholdName:"Tan household",activeHouseholdCurrency:"SGD",currencySettingAvailable:true,memberships:[{householdId:"h1",userId:"u1",role}]});
    if(u.pathname==="/api/family")return json(r,{family});
    if(u.pathname==="/api/policies")return json(r,{householdId:"h1",documentSafetyMode:"malware_scan",policies:library});
    if(u.pathname==="/api/plan")return json(r,{plan:"free",name:"Free",upgrade:false,owner:role==="owner"});
    if(u.pathname==="/api/health")return json(r,{ok:true});
    if(u.pathname==="/api/feedback")return json(r,{open:false});
    if(u.pathname==="/api/benefit-table")return json(r,{enabled:false,people:[],documents:[]});
    if(u.pathname==="/api/ledger")return json(r,{rows:[],reading:{documents:[]}});
    if(u.pathname==="/api/reading-reports")return json(r,{kept:false,fixed:{documents:[],people:[]}});
    if(u.pathname==="/api/policies/folders")return json(r,{ready:false,canManage:false,auto:false,handled:[],folders:[]});
    unknownGet.push(u.pathname);return json(r,{error:"Unknown synthetic GET"},404);
  });
  try{
    await page.goto("/policies");
    const cards=page.locator(".document-card");
    await expect(cards).toHaveCount(library.length);
    const expected=EXPECTED_LAYOUT==="candidate"?candidate:baseline;
    for(const [i,fixture] of library.entries()){
      const card=page.locator(`.document-card[data-policy-id="${fixture.id}"]`);
      await expect(card.locator(".document-title strong")).toHaveText(fixture.product_name);
      await expect(card.getByTestId("document-status")).toHaveText(expected[i]);
      if(i<5)await expect(card.getByTestId("document-status")).toHaveClass(/partial/);
    }
    const held=page.locator(`.document-card[data-policy-id="${library[0].id}"]`);
    const missed=page.locator(`.document-card[data-policy-id="${library[1].id}"]`);
    const pending=page.locator(`.document-card[data-policy-id="${library[2].id}"]`);
    const exhausted=page.locator(`.document-card[data-policy-id="${library[3].id}"]`);
    const unread=page.locator(`.document-card[data-policy-id="${library[4].id}"]`);
    await expect(held.getByTestId("read-in-part")).toBeVisible();
    await expect(missed.getByTestId("pages-not-read")).toContainText("4");
    await expect(pending.getByTestId("cover-reading-pending")).toBeVisible();
    await expect(exhausted.getByTestId("cover-reading-pending")).toBeVisible();
    await expect(unread.getByTestId("pages-not-read-yet")).toContainText("2 and 5");
    if(EXPECTED_LAYOUT==="candidate")await expect(cards.first()).not.toContainText("Some amounts not used");
    if(role==="member"){
      await expect(page.getByTestId("upload-owner-only")).toBeVisible();
      await expect(page.getByTestId("read-again-pages")).toHaveCount(0);
    }else{
      await expect(missed.getByTestId("read-again-pages")).toBeVisible();
      await expect(exhausted.getByTestId("read-again-pages")).toBeVisible();
    }
    await page.evaluate(()=>document.fonts.ready);
    // Next development indicator only; no product alterations.
    await page.addStyleTag({content:"nextjs-portal{display:none!important}"});
    const settle=()=>page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    await page.evaluate(()=>window.scrollTo(0,0)); await settle();
    const geometry=await page.evaluate(()=>({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,font:document.fonts.check("16px Sora"),scrollY}));
    expect(geometry.width).toBe(width);expect(geometry.height).toBe(height);expect(geometry.scrollWidth).toBeLessThanOrEqual(width);expect(geometry.font).toBe(true);expect(geometry.scrollY).toBe(0);
    const prefix="visual-review-documents-focused-"+EXPECTED_LAYOUT+"-"+role+"-"+width;
    const fold=await page.screenshot({path:info.outputPath(prefix+"-fold.png"),animations:"disabled"});
    expect([fold.readUInt32BE(16),fold.readUInt32BE(20)]).toEqual([width,height]);
    expect(external).toEqual([]);expect(mutations).toEqual([]);expect(unknownGet).toEqual([]);expect(pageErrors).toEqual([]);
    const captures=[];
    // An independent real viewport crop for each actual document card, not a tiled or full-page image.
    // Scroll the actual element into view; verify the full integer-enclosing rectangle is unobscured.
    for(const [i,fixture] of library.entries()){
      const card=page.locator(`.document-card[data-policy-id="${fixture.id}"]`);
      await card.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant" as ScrollBehavior}));
      await settle();
      const measure=()=>card.evaluate(el=>{
        const r=el.getBoundingClientRect(),nav=document.querySelector(".sidebar")?.getBoundingClientRect();
        return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height,viewportWidth:innerWidth,viewportHeight:innerHeight,scrollY,navTop:nav?.top??null,navBottom:nav?.bottom??null};
      });
      const before=await measure();
      const clip={x:Math.floor(before.left),y:Math.floor(before.top),width:Math.ceil(before.right)-Math.floor(before.left),height:Math.ceil(before.bottom)-Math.floor(before.top)};
      expect(before.viewportWidth).toBe(width);expect(before.viewportHeight).toBe(height);
      expect(clip.width).toBeGreaterThan(0);expect(clip.height).toBeGreaterThan(0);
      expect(clip.x).toBeGreaterThanOrEqual(0);expect(clip.y).toBeGreaterThanOrEqual(0);
      expect(clip.x+clip.width).toBeLessThanOrEqual(width);expect(clip.y+clip.height).toBeLessThanOrEqual(height);
      if(width<600&&before.navTop!==null)expect(clip.y+clip.height).toBeLessThanOrEqual(Math.floor(before.navTop));
      if(width>600&&before.navBottom!==null)expect(clip.y).toBeGreaterThanOrEqual(Math.ceil(before.navBottom));
      const png=await page.screenshot({path:info.outputPath(prefix+"-card-"+(i+1)+".png"),clip,animations:"disabled"});
      expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([clip.width,clip.height]);
      await settle();expect(await measure()).toEqual(before);
      await expect(card.getByTestId("document-status")).toHaveText(expected[i]);
      captures.push({id:fixture.id,title:fixture.product_name,status:expected[i],before,clip});
    }
    expect(external).toEqual([]);expect(mutations).toEqual([]);expect(unknownGet).toEqual([]);expect(pageErrors).toEqual([]);
    writeFileSync(info.outputPath(prefix+".json"),JSON.stringify({synthetic:true,visualScope:"focused-fold-and-cards-not-full-page",variant:EXPECTED_LAYOUT,role,geometry,expected,captures,external,mutations,unknownGet,pageErrors,checkout:process.env.GITHUB_SHA??"local",headSha:process.env.UI_REVIEW_HEAD_SHA??"local"}));
  }finally{await context.close();}
});
