/** Preview-only synthetic Home screenshots: same fixture at 390×844 and 1440×900.
 * Never run against production. Existing r8 localhost dev identity, no real data or API mutations.
 * The capture-only baseline has the same body with EXPECTED_LAYOUT = "baseline".
 */
import { writeFileSync } from "node:fs";
import { test, expect, devices, type Browser, type TestInfo, type Route } from "@playwright/test";

const EXPECTED_LAYOUT = "candidate" as "baseline" | "candidate";
const baseURL = new URL(process.env.E2E_R8_BASE_URL ?? "http://localhost:3200");
if (!["localhost", "127.0.0.1"].includes(baseURL.hostname) || baseURL.protocol !== "http:") throw new Error("Synthetic preview must use a local dev server");
const family = [
  {id:"m1",display_name:"Alex Tan",preferred_name:"Alex",relationship:"self",policy_count:4,cover_count:4},
  {id:"m2",display_name:"Mei Tan",preferred_name:"Mei",relationship:"spouse",policy_count:2,cover_count:2},
  {id:"m3",display_name:"Jia Tan",preferred_name:"Jia",relationship:"child",under_18:true,policy_count:0,cover_count:0},
];
const card = (category:string, policyName:string) => ({category,status:"covered",policyNames:[policyName],reviewRequired:false,amount:null,displayAmount:null,currency:null,count:1,derived:false});
const covers = [card("Hospitalisation","Harbourline Health Plan"),card("Death","Harbourline Family Life"),card("Critical Illness","Oakfield Critical Protect"),card("Personal Accident","Cedar Family Accident")];
const dates = [
  {key:"d1",name:"Harbourline Health Plan",insurer:"Harbourline",state:"until",sooner:[],documentIds:["doc1"],endsOn:"2027-08-31",endsText:"31 Aug 2027",source:{documentId:"doc1",page:2},renewal:null},
  {key:"d2",name:"Cedar Family Accident",insurer:"Cedar",state:"until",sooner:[],documentIds:["doc2"],endsOn:"2027-12-31",endsText:"31 Dec 2027",source:{documentId:"doc2",page:1},renewal:null},
];
const empty = {family:[],activeMember:null,coverages:[],premiums:{monthly:null,annual:null,items:[]},reminders:[],unclaimed:[],quality:{needsReview:0,referenceDocs:0,personalDocs:0}};
const json=(route:Route,body:unknown,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(body)});
const scenarios=["returning","attention","empty","member","person-empty"] as const;
type Scenario=typeof scenarios[number];

async function review(browser:Browser, info:TestInfo, scenario:Scenario, width:number,height:number) {
  const context=await browser.newContext({...(width<600?devices["Pixel 5"]:{}),viewport:{width,height},deviceScaleFactor:1,reducedMotion:"reduce",serviceWorkers:"block",baseURL:baseURL.origin});
  const page=await context.newPage(); const external:string[]=[], mutations:string[]=[], unknownGet:string[]=[], pageErrors:string[]=[];
  page.on("pageerror",e=>pageErrors.push(e.message));
  const role=scenario==="member"?"member":"owner";
  await context.route("**/*",async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin!==baseURL.origin && u.protocol!=="data:" && u.protocol!=="blob:"){external.push(u.origin);return route.abort();}
    if(!u.pathname.startsWith("/api/")) return route.continue();
    if(req.method()!=="GET"){mutations.push(req.method()+" "+u.pathname);return json(route,{error:"Synthetic preview refuses mutations"},403);}
    if(u.pathname==="/api/household")return json(route,{activeHouseholdId:"h1",activeHouseholdName:"Tan household",activeHouseholdCurrency:"SGD",currencySettingAvailable:true,memberships:[{householdId:"h1",userId:"u1",role}]});
    if(u.pathname==="/api/plan")return json(route,{plan:"free",name:"Free",upgrade:false,owner:role==="owner"});
    if(u.pathname==="/api/health")return json(route,{ok:true});
    if(u.pathname==="/api/feedback")return json(route,{open:false});
    if(u.pathname==="/api/dashboard"){
      if(scenario==="empty")return json(route,empty);
      const id=u.searchParams.get("familyMemberId")??(scenario==="person-empty"?"m3":"m1"),active=family.find(m=>m.id===id)??family[0];
      const cs=id==="m2"?[covers[0],covers[3]]:id==="m3"?[]:covers;
      return json(route,{...empty,family,activeMember:active,coverages:cs,quality:{needsReview:0,referenceDocs:0,personalDocs:active.policy_count},
        ...(scenario==="attention"&&id==="m1"?{reading:1,lapseWarnings:[{documentId:"notice1",productName:"Harbourline Health Plan",lapsesOn:"2027-01-31"}],exclusions:["The insurer’s letter excludes treatment for a named pre-existing condition."],notFullyRead:"One document needs a further check."}:{})});
    }
    if(u.pathname==="/api/policies/dates")return json(route,{policies:scenario==="empty"||scenario==="person-empty"?[]:dates,canAnswer:role==="owner"});
    if(u.pathname==="/api/policies")return json(route,{policies:scenario==="attention"?[{id:"locked1",product_name:"Cedar Renewal",insurer:"Cedar",original_filename:"synthetic.pdf",document_role:"schedule",processing_status:"failed",processing_error:"This PDF is password protected and was uploaded without its password.",personal_coverage_confirmed:false,detected_people:[],upload_choice:"m1",linked_people:[]}]:[]});
    if(u.pathname==="/api/claims")return json(route,{claims:[]});
    unknownGet.push(u.pathname); return json(route,{error:"Unknown synthetic GET"},404);
  });
  try{
    await page.goto("/");
    const home=page.locator(".dashboard-page"); await expect(home).toBeVisible();
    if(scenario==="empty"){
      await expect(page.getByTestId("empty-portfolio")).toBeVisible();
      await expect(page.getByRole("heading",{level:1})).toHaveText("Let’s read your first policy.");
      await expect(page.getByTestId("home-cards")).toHaveCount(0);
      await expect(page.getByTestId("home-ask")).toHaveCount(0);
    }else if(scenario==="person-empty"){
      await expect(page.getByTestId("person-nothing-yet")).toBeVisible();
      await expect(page.getByRole("heading",{level:1})).toHaveText("Jia’s protection");
      await expect(page.getByTestId("home-cards")).toHaveCount(0);
    }else{
      const cards=page.getByTestId("home-cards");
      await expect(cards.locator(".coverage-card")).toHaveCount(4);
      // No Home amount; actual supporting source link/status remain.
      await expect(cards.locator(".coverage-amount")).toHaveCount(0);
      await expect(cards).toContainText("Harbourline Health Plan");
      await expect(cards.getByRole("link",{name:/Hospitalisation/})).toHaveAttribute("href","/coverage?member=m1&category=Hospitalisation");
      await expect(cards).toContainText("Cover found");
      await expect(page.getByTestId("home-policy-dates")).toBeVisible();
      await expect(page.getByTestId("home-ask")).toBeVisible();
      if(scenario==="attention"){
        await expect(page.getByTestId("home-lapse-warnings")).toBeVisible();
        await expect(page.getByTestId("home-exclusions")).toBeVisible();
        await expect(page.getByTestId("home-attention")).toContainText("Cedar Renewal");
      }
      if(scenario==="member")await expect(page.locator(".home-cards-head .text-link")).toHaveCount(0);
      else await expect(page.locator(".home-cards-head .text-link")).toHaveAttribute("href","/policies");
      if(EXPECTED_LAYOUT==="candidate"){
        await expect(page.getByTestId("home-cover-scope")).toHaveText("From the documents on file");
        await expect(home.locator(".home-details")).toHaveCount(1);
        expect(await page.getByTestId("home-ask").evaluate(el=>!!(el.compareDocumentPosition(document.querySelector(".home-details")!)&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
      }else await expect(home.locator(".home-details")).toHaveCount(0);
    }
    await page.evaluate(()=>document.fonts.ready);
    // Suppress only the Next development indicator (not a product control); no app DOM or CSS changes.
    await page.addStyleTag({content:"nextjs-portal{display:none!important}"});
    await page.evaluate(()=>window.scrollTo(0,0)); await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const measure=()=>page.evaluate(()=>{
      const doc=document.documentElement,root=document.querySelector(".dashboard-page")!,last=[...root.children].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;}).at(-1);
      const fab=document.querySelector<HTMLElement>(".home-ask-fab"),style=fab?getComputedStyle(fab):null,rect=fab?.getBoundingClientRect(),parent=fab?.parentElement?getComputedStyle(fab.parentElement):null;
      const visible=!!(fab&&style&&rect&&style.display!=="none"&&rect.height>0);
      const flow=visible&&style?.position==="static"?rect!.height+(parseFloat(style.marginTop)||0)+(parseFloat(style.marginBottom)||0)+(parseFloat(parent?.rowGap??"0")||0):0;
      return {width:innerWidth,height:innerHeight,scrollHeight:doc.scrollHeight,scrollWidth:doc.scrollWidth,font:document.fonts.check("16px Sora"),scrollY,rootBottom:root.getBoundingClientRect().bottom+scrollY,lastContentBottom:last?last.getBoundingClientRect().bottom+scrollY:null,navBottom:document.querySelector("nav.nav")?.getBoundingClientRect().bottom??null,fab:{visible,position:style?.position??null,display:style?.display??null,flow}};
    });
    const geometry=await measure();
    expect(geometry.width).toBe(width);expect(geometry.height).toBe(height);expect(geometry.scrollWidth).toBeLessThanOrEqual(width);expect(geometry.scrollY).toBe(0);expect(geometry.font).toBe(true);
    expect(external).toEqual([]);expect(mutations).toEqual([]);expect(unknownGet).toEqual([]);expect(pageErrors).toEqual([]);
    const prefix="visual-review-home-"+EXPECTED_LAYOUT+"-"+scenario+"-"+width;
    const fold=await page.screenshot({path:info.outputPath(prefix+"-fold.png"),animations:"disabled"});
    // Capture the top-state complete document without Playwright's fullPage viewport resize or scrolling.
    const cdp=await context.newCDPSession(page);
    const captured=await cdp.send("Page.captureScreenshot",{format:"png",fromSurface:true,captureBeyondViewport:true,clip:{x:0,y:0,width,height:Math.max(height,geometry.scrollHeight),scale:1}});
    await cdp.detach();
    const full=Buffer.from(captured.data,"base64");
    writeFileSync(info.outputPath(prefix+"-full.png"),full);
    await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const topAfter=await measure();
    expect(topAfter).toEqual(geometry);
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
    // On phones the Ask affordance is in-flow; entering the Ask panel hides it.
    // Its measured height, margins and parent grid gap explain only that actual flow change.
    if(Math.abs(delta)>1){
      expect(width).toBe(390);
      expect(geometry.fab.visible).toBe(true);expect(geometry.fab.position).toBe("static");
      expect(bottom.fab.visible).toBe(false);expect(bottom.fab.display).toBe("none");
      expect(geometry.fab.flow).toBeGreaterThan(0);
      expect(Math.abs(delta-geometry.fab.flow)).toBeLessThanOrEqual(1);
      expect(Math.abs((geometry.rootBottom-bottom.rootBottom)-delta)).toBeLessThanOrEqual(1);
    }
    const captureDelta={pixels:delta,explainedFabFlow:Math.abs(delta)>1?geometry.fab.flow:0};
    expect(bottom.lastContentBottom!).toBeLessThanOrEqual(bottom.documentHeight+1);
    expect(external).toEqual([]);expect(mutations).toEqual([]);expect(unknownGet).toEqual([]);expect(pageErrors).toEqual([]);
    writeFileSync(info.outputPath(prefix+".json"),JSON.stringify({synthetic:true,variant:EXPECTED_LAYOUT,scenario,geometry,topAfter,bottom,captureDelta,external,mutations,unknownGet,pageErrors,checkout:process.env.GITHUB_SHA??"local",headSha:process.env.UI_REVIEW_HEAD_SHA??"local"}));
  }finally{await context.close();}
}
for(const scenario of scenarios)for(const [width,height] of [[390,844],[1440,900]])test("Synthetic Home visual review "+scenario+" "+width,async({browser},info)=>review(browser,info,scenario,width,height));
