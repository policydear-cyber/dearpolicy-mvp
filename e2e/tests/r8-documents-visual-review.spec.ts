/** Preview-only synthetic Documents screenshots; no real files, login, network or writes.
 * Existing r8 localhost app + synthetic route fixtures. Baseline version differs only in EXPECTED_LAYOUT.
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
for(const role of ["owner","member"] as const)for(const [width,height] of [[390,844],[1440,900]])test("Synthetic Documents visual review "+role+" "+width,async({browser},info)=>{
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
    // Next dev indicator only; not product DOM or content.
    await page.addStyleTag({content:"nextjs-portal{display:none!important}"});
    await page.evaluate(()=>window.scrollTo(0,0));await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const measure=()=>page.evaluate(()=>{
      const doc=document.documentElement,root=document.querySelector(".documents-page")!,last=[...root.querySelectorAll(".document-card")].at(-1);
      return {width:innerWidth,height:innerHeight,scrollHeight:doc.scrollHeight,scrollWidth:doc.scrollWidth,font:document.fonts.check("16px Sora"),scrollY,rootBottom:root.getBoundingClientRect().bottom+scrollY,lastContentBottom:last?last.getBoundingClientRect().bottom+scrollY:null,navBottom:document.querySelector("nav.nav")?.getBoundingClientRect().bottom??null};
    });
    const settle=()=>page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    // Resolve a late layout commit before taking the first exact frame.
    await settle();
    let geometry=await measure();
    await settle();
    const stableBefore=await measure();
    expect(stableBefore).toEqual(geometry);
    expect(geometry.width).toBe(width);expect(geometry.height).toBe(height);expect(geometry.scrollWidth).toBeLessThanOrEqual(width);expect(geometry.font).toBe(true);expect(geometry.scrollY).toBe(0);
    expect(external).toEqual([]);expect(mutations).toEqual([]);expect(unknownGet).toEqual([]);expect(pageErrors).toEqual([]);
    const prefix="visual-review-documents-"+EXPECTED_LAYOUT+"-"+role+"-"+width;
    // Capture a fixed viewport and the complete top-state document. If the observed owner desktop
    // trailing layout changes after the capture but the content/viewport are exactly identical,
    // discard that buffer, settle the new top state, and recapture once (no partial artifact).
    const cdp=await context.newCDPSession(page);
    const capture=async (g:typeof geometry)=>{
      const fold=await page.screenshot({animations:"disabled"});
      const captured=await cdp.send("Page.captureScreenshot",{format:"png",fromSurface:true,captureBeyondViewport:true,clip:{x:0,y:0,width,height:Math.max(height,g.scrollHeight),scale:1}});
      return {fold,full:Buffer.from(captured.data,"base64")};
    };
    let frames=await capture(geometry), firstGeometry:null|typeof geometry=null;
    await settle();
    let topAfter=await measure();
    if(JSON.stringify(topAfter)!==JSON.stringify(geometry)){
      expect(role).toBe("owner");expect(width).toBe(1440);
      const rest=(g:typeof geometry)=>{const {rootBottom,scrollHeight,...same}=g;return same;};
      expect(rest(topAfter)).toEqual(rest(geometry));
      expect(topAfter.rootBottom).not.toBe(geometry.rootBottom);
      expect(topAfter.scrollHeight).not.toBe(geometry.scrollHeight);
      expect(Math.abs((topAfter.rootBottom-geometry.rootBottom)-(topAfter.scrollHeight-geometry.scrollHeight))).toBeLessThanOrEqual(1);
      firstGeometry=geometry;geometry=topAfter;
      await settle();expect(await measure()).toEqual(geometry);
      frames=await capture(geometry);
      await settle();topAfter=await measure();
    }
    await cdp.detach();
    expect(topAfter).toEqual(geometry);
    const {fold,full}=frames;
    writeFileSync(info.outputPath(prefix+"-fold.png"),fold);
    writeFileSync(info.outputPath(prefix+"-full.png"),full);
    expect(geometry.lastContentBottom).not.toBeNull();
    expect(geometry.lastContentBottom!).toBeLessThanOrEqual(geometry.rootBottom+1);
    expect(geometry.rootBottom).toBeLessThanOrEqual(geometry.scrollHeight+1);
    expect([fold.readUInt32BE(16),fold.readUInt32BE(20)]).toEqual([width,height]);
    expect([full.readUInt32BE(16),full.readUInt32BE(20)]).toEqual([width,Math.max(height,geometry.scrollHeight)]);
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const measuredBottom=await measure();
    const bottom={...measuredBottom,viewport:measuredBottom.height,documentHeight:measuredBottom.scrollHeight};
    expect(Math.abs(bottom.scrollY+bottom.viewport-bottom.documentHeight)).toBeLessThanOrEqual(1);
    expect(bottom.width).toBe(width);expect(bottom.height).toBe(height);expect(bottom.scrollWidth).toBeLessThanOrEqual(width);
    expect(bottom.lastContentBottom).not.toBeNull();
    const delta=geometry.scrollHeight-bottom.documentHeight;
    // A one-pixel DOM rounding difference is allowed between independent scroll states, never in PNG size.
    expect(Math.abs(delta)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.rootBottom-bottom.rootBottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.lastContentBottom!-bottom.lastContentBottom!)).toBeLessThanOrEqual(1);
    const captureDelta={pixels:delta,explainedFabFlow:0};
    expect(bottom.lastContentBottom!).toBeLessThanOrEqual(bottom.documentHeight+1);
    for(const [i,card] of [held,missed,pending,exhausted,unread].entries())await card.screenshot({path:info.outputPath(prefix+"-state-"+(i+1)+".png"),animations:"disabled"});
    expect(external).toEqual([]);expect(mutations).toEqual([]);expect(unknownGet).toEqual([]);expect(pageErrors).toEqual([]);
    writeFileSync(info.outputPath(prefix+".json"),JSON.stringify({synthetic:true,variant:EXPECTED_LAYOUT,role,geometry,topAfter,firstGeometry,bottom,captureDelta,expected,external,mutations,unknownGet,pageErrors,checkout:process.env.GITHUB_SHA??"local",headSha:process.env.UI_REVIEW_HEAD_SHA??"local"}));
  }finally{await context.close();}
});
