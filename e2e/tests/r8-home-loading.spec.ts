/**
 * Home's first load says what is loading and, after a few seconds, that it is still going (Live tester, 14 Dec: a cold
 * load sat on a bare "Loading…" for several seconds). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-home-loading
 */
import { test, expect, type Route } from "@playwright/test";

const T0 = new Date("2026-12-14T09:00:00Z").getTime();
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

test("A slow first load says what is loading, then that it is still loading", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") { await new Promise((r) => setTimeout(r, 8000)); return json(route, { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } }); }
    return json(route, {});
  });
  await page.goto("/");
  const loading = page.getByTestId("home-loading");
  await expect(loading).toHaveText("Loading your cover…");
  await expect(loading).toHaveText("Still loading your cover. On a slow connection this can take a few more seconds.", { timeout: 7000 });
  await expect(page.getByTestId("empty-portfolio")).toBeVisible({ timeout: 10_000 });
  await expect(loading).toHaveCount(0);
});

test("The still-loading words come only after five seconds, stay one status, and go when the data arrives (clock)", async ({ page }) => {
  let release!: () => void;
  const ready = new Promise<void>((r) => { release = r; });
  // Paused before the page loads, so only runFor moves the clock: the five-second boundary is exact (4999 ms vs 5000 ms).
  await page.clock.install({ time: T0 });
  await page.clock.pauseAt(T0 + 1000);
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") { await ready; return json(route, { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } }); }
    return json(route, {});
  });
  await page.goto("/");
  const loading = page.getByTestId("home-loading");
  await expect(loading).toHaveText("Loading your cover…");
  await expect(loading).toHaveAttribute("role", "status");
  await page.clock.runFor(2000);
  await expect(loading).toHaveText("Loading your cover…");
  await page.clock.runFor(2999);
  await expect(loading).toHaveText("Loading your cover…");
  await page.clock.runFor(1);
  await expect(loading).toHaveText("Still loading your cover. On a slow connection this can take a few more seconds.");
  await expect(loading).toHaveAttribute("role", "status");
  release();
  await expect(page.getByTestId("empty-portfolio")).toBeVisible({ timeout: 10_000 });
  await expect(loading).toHaveCount(0);
});

test("A load that finishes before five seconds never shows the still-loading words (clock)", async ({ page }) => {
  let release!: () => void;
  const ready = new Promise<void>((r) => { release = r; });
  // Paused before the page loads, so only runFor moves the clock: the five-second boundary is exact (4999 ms vs 5000 ms).
  await page.clock.install({ time: T0 });
  await page.clock.pauseAt(T0 + 1000);
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") { await ready; return json(route, { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } }); }
    return json(route, {});
  });
  await page.goto("/");
  await expect(page.getByTestId("home-loading")).toHaveText("Loading your cover…");
  await page.clock.runFor(3000);
  release();
  await expect(page.getByTestId("empty-portfolio")).toBeVisible({ timeout: 10_000 });
  await page.clock.runFor(5000);
  await expect(page.getByText("Still loading your cover", { exact: false })).toHaveCount(0);
});

// First-use phone walk, 24 Dec: a new household's very first Home showed the returning household's heading ("Your
// family's protection") with Add person and Upload while it loaded, then swapped to the getting-started steps.
const EMPTY = { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } };
const FILLED = { ...EMPTY, family: [{ id: "11111111-1111-4111-8111-111111111111", display_name: "Lim Ah Kow", preferred_name: "Ah Kow", relationship: "self" }],
  activeMember: { id: "11111111-1111-4111-8111-111111111111", display_name: "Lim Ah Kow", preferred_name: "Ah Kow", relationship: "self" }, quality: { needsReview: 0, referenceDocs: 0, personalDocs: 1 } };

async function slowHome(page: import("@playwright/test").Page, body: unknown) {
  let release!: () => void;
  const ready = new Promise<void>((r) => { release = r; });
  await page.unroute("**/api/**").catch(() => undefined);
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") { await ready; return json(route, body); }
    return json(route, {});
  });
  return release;
}

test("A new household's first Home shows only the loading card, never the returning household's heading and buttons", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const release = await slowHome(page, EMPTY);
  await page.goto("/");
  await expect(page.getByTestId("home-loading")).toHaveText("Loading your cover…");
  await expect(page.getByText("Your family’s protection")).toBeHidden();
  await expect(page.locator(".member-pill.add:visible")).toHaveCount(0);
  await expect(page.locator(".home-cards-head")).toBeHidden();
  // The page still has one heading for a screen reader while it loads.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Home");
  release();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Let’s read your first policy.");
  await expect(page.getByTestId("empty-portfolio")).toBeVisible();
});

test("Once this browser has shown the household's cover, a later load keeps the heading while it loads; an empty household never counts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release = await slowHome(page, FILLED);
  await page.goto("/");
  await expect(page.getByTestId("home-loading")).toBeVisible();
  await expect(page.locator(".home-cards-head")).toBeHidden();
  release();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ah Kow’s protection");
  expect(await page.evaluate(() => localStorage.getItem("dearpolicy.homeSeen"))).toBe("1");

  // The heading, people and Upload are in place from the first paint, so nothing moves when the page wakes up
  // (Test engineer, PR 1375: they used to appear late and push the loading card down, layout shift 0.159).
  await page.addInitScript(() => {
    const w = window as unknown as { __shift: number };
    w.__shift = 0;
    new PerformanceObserver((list) => { for (const e of list.getEntries()) w.__shift += (e as unknown as { value: number }).value; }).observe({ type: "layout-shift", buffered: true });
  });
  release = await slowHome(page, FILLED);
  await page.reload();
  await expect(page.getByTestId("home-loading")).toHaveText("Loading your cover…");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your family’s protection");
  await expect(page.getByTestId("home-first-load")).toBeHidden();
  await expect(page.locator(".member-pill.add")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.getAttribute("data-home-seen"))).toBe("1");
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as unknown as { __shift: number }).__shift)).toBeLessThan(0.02);
  release();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ah Kow’s protection");

  // A household that is still empty never sets the flag.
  await page.evaluate(() => localStorage.removeItem("dearpolicy.homeSeen"));
  release = await slowHome(page, EMPTY);
  await page.reload();
  await expect(page.getByTestId("home-loading")).toBeVisible();
  await expect(page.locator(".home-cards-head")).toBeHidden();
  release();
  await expect(page.getByTestId("empty-portfolio")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("dearpolicy.homeSeen"))).toBeNull();
});

// Contract replay: authorized synthetic scope, not a claim that an API emitted malformed data.
const ancillaryMember={id:"11111111-1111-4111-8111-111111111111",display_name:"Fern Vale",relationship:"self",policy_count:1,cover_count:1};
const ancillaryTile={category:"Death",status:"covered",reviewRequired:false,amount:4200,displayAmount:null,currency:"SGD",count:1,policyNames:["Fern Shield"],sources:["Fern Shield"],derived:false,
 parts:[{name:"Fern Shield",amount:4200,currency:"SGD"}]};
const ancillaryDashboard={...EMPTY,family:[ancillaryMember],activeMember:ancillaryMember,quality:{needsReview:0,referenceDocs:0,personalDocs:1},
 coverages:[ancillaryTile],lapseWarnings:[{documentId:"notice",productName:"Fern Shield",lapsesOn:"15 Jan 2027"}],payAsks:["Fern Shield premium notice."]};
const ancillaryDetail={member:{id:ancillaryMember.id,name:ancillaryMember.display_name},category:"Death",verdict:"covered",
 confirmed:[{id:"fern",policy_id:"fern",coverage_product_name:"Fern Shield",product_name:"Fern Shield",original_filename:"Fern.pdf",insurer:"Fern",policy_number:null,document_role:"personal_schedule",document_authority_label:"Policy schedule",effective_date:null,source_page:7,evidence_verified:true,evidence_text:"Death benefit S$4,200",notes:null,amount:"4200",currency:"SGD"}],
 derived:[],reference:[{id:"ref",policy_id:"ref-policy",product_name:"Fern Wording",document_name:"Fern Wording",original_filename:"Wording.pdf",insurer:"Fern",notes:null,source_page:2,document_product:"Fern Wording",document_role:"policy_wording"}],
 table:[{benefit:"Verified benefit",product:"Fern Shield",cover:"Death",plan:null,figure:"S$4,200",note:null,detail:null,document:"Fern Shield",page:7,excerpt:"Death benefit S$4,200"}]};
test("Home malformed optional notice data cannot invent a warning or discard a good scoped card",async({page})=>{
 let dashboard:unknown=ancillaryDashboard;
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.name));
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/dashboard")return json(route,dashboard);
  if(path==="/api/household")return json(route,{activeHouseholdId:"h1",memberships:[{householdId:"h1",role:"owner"}]});
  if(path==="/api/family")return json(route,{family:[ancillaryMember]});
  if(path==="/api/policies")return json(route,{policies:[]});
  if(path==="/api/claims")return json(route,{claims:[]});
  return json(route,{});
 });
 for(const bad of [null,{lapseWarnings:[null]},{lapseWarnings:[{documentId:"poison",productName:"Poison",lapsesOn:{day:1}}]},{payAsks:[{text:"Poison"}]},{payAsks:["Fern Shield premium notice.",{text:"Poison"}]}]){
  dashboard=bad?{...ancillaryDashboard,...bad}:ancillaryDashboard;
  await page.goto("/?familyMemberId="+ancillaryMember.id);
  await expect(page.getByTestId("home-cards")).toContainText("Fern Shield");
  if(bad){
   await expect(page.getByTestId("home-partial-coverage")).toBeVisible();
   await expect(page.getByTestId("home-lapse-warnings")).toHaveCount(0);
   await expect(page.getByTestId("home-pay-asks")).toHaveCount(0);
   await expect(page.locator(".dashboard-page")).not.toContainText(/Poison|Cover found/);
  }else{
   await expect(page.getByTestId("home-lapse-warnings")).toContainText("15 Jan 2027");
   await expect(page.getByTestId("home-pay-asks")).toContainText("Fern Shield premium notice.");
   await expect(page.getByTestId("home-partial-coverage")).toHaveCount(0);
  }
  await expect(page.getByText("This page didn’t load properly.")).toHaveCount(0);
 }
 expect(errors).toEqual([]);
});
test("Coverage malformed optional table reference and summary data cannot crash or invent amounts",async({page})=>{
 let dashboard:unknown=ancillaryDashboard,detail:unknown=ancillaryDetail;
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.name));
 await page.route("**/api/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==="/api/dashboard")return json(route,dashboard);
  if(path==="/api/coverage")return json(route,detail);
  if(path==="/api/household")return json(route,{activeHouseholdId:"h1",memberships:[{householdId:"h1",role:"owner"}]});
  if(path==="/api/family")return json(route,{family:[ancillaryMember]});
  if(path==="/api/policies")return json(route,{policies:[]});
  if(path==="/api/claims")return json(route,{claims:[]});
  return json(route,{});
 });
 const root=page.locator(".cover-detail-page");
 for(const bad of [null,{table:[null]},{table:[{...ancillaryDetail.table[0],page:-1,figure:"Poison"}]},{reference:[null]},{reference:[{...ancillaryDetail.reference[0],product_name:{text:"Poison"}}]}]){
  detail=bad?{...ancillaryDetail,...bad}:ancillaryDetail;
  await page.goto("/coverage?member="+ancillaryMember.id+"&category=Death");
  await expect(root.locator(".evidence-card").first()).toContainText("Fern Shield");
  if(bad){
   await expect(root.locator(".evidence-card")).toHaveCount(1);
   await expect(root.locator(".evidence-card")).toContainText("Source on file · amount not confirmed");
   await expect(root.locator(".evidence-amount")).toHaveCount(0);
   await expect(page.getByTestId("cover-summary")).toHaveCount(0);
   await expect(root).not.toContainText(/Poison|No separate product info was needed/);
  }else{
   await expect(page.getByTestId("cover-summary")).toContainText("4,200");
   await expect(root).toContainText("Fern Wording");
   await expect(root).toContainText("Verified benefit");
  }
 }
 detail=ancillaryDetail;
 for(const parts of [[null],[{...ancillaryTile.parts[0],name:{text:"Poison"}}]]){
  dashboard={...ancillaryDashboard,coverages:[{...ancillaryTile,parts}]};
  await page.goto("/coverage?member="+ancillaryMember.id+"&category=Death");
  await expect(root.locator(".evidence-card").first()).toContainText("Fern Shield");
  await expect(root.locator(".lead")).toContainText("couldn’t check its dates");
  await expect(page.getByTestId("cover-summary")).toHaveCount(0);
  await expect(root).not.toContainText("Poison");
 }
 await expect(page.getByText("This page didn’t load properly.")).toHaveCount(0);
 expect(errors).toEqual([]);
});

test("Tapping another person shows their name and that their cover is loading, never the last person's cards", async ({ page }) => {
  let release!: () => void;
  const ready = new Promise<void>((r) => { release = r; });
  const family = [["m1", "Ada Vale", "self"], ["m2", "Bram Vale", "spouse"]].map(([id, display_name, relationship]) => ({ id, display_name, relationship, policy_count: 1, cover_count: 1 }));
  const card = (category: string) => ({ category, status: "covered", reviewRequired: false, amount: null, displayAmount: null, currency: null, count: 1, policyNames: ["Wren Plan"], derived: false });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (url.pathname === "/api/dashboard") {
      const second = url.searchParams.get("familyMemberId") === "m2";
      if (second) await ready;
      return json(route, { family, activeMember: family[second ? 1 : 0], coverages: [card(second ? "Dental" : "Travel")], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 1 } });
    }
    return json(route, {});
  });
  await page.goto("/");
  const cards = page.getByTestId("home-cards"), loading = page.getByTestId("home-loading"), pill = (name: string) => page.locator(".member-pill", { hasText: name });
  await expect(cards).toContainText("Travel");
  await pill("Bram Vale").click();
  await expect(page.locator("#home-cards-title")).toHaveText("Bram Vale\u2019s protection");
  await expect(pill("Bram Vale")).toHaveAttribute("aria-pressed", "true");
  await expect(pill("Ada Vale")).toHaveAttribute("aria-pressed", "false");
  await expect(loading).toHaveText("Loading Bram Vale\u2019s cover\u2026");
  await expect(cards).toHaveCount(0);
  release();
  await expect(cards).toContainText("Dental");
  await expect(loading).toHaveCount(0);
  await expect(cards).not.toContainText("Travel");
  await test.step("Home and Coverage retain only the current authorized scope through late replies",async()=>{
    const scoped=await page.context().newPage();
    try{await scoped.setViewportSize({width:390,height:844});await memberScopeRace(scoped);}finally{await scoped.close();}
  });
});

async function memberScopeRace(page:import("@playwright/test").Page){
 const A="10000000-0000-4000-8000-000000000001",B="20000000-0000-4000-8000-000000000002";
 const roster=[{id:A,display_name:"Fern Vale",relationship:"self",policy_count:1,cover_count:1},{id:B,display_name:"Robin Lake",relationship:"child",policy_count:1,cover_count:1}];
 const oldMarker=/Cedar Shield|Cedar only|Cedar.pdf|81,?300|Wrist referral|47 days|Finch check|Elm Annex|Amber rider/i;
 const newMarker=/Birch Guard|Birch only|Birch.pdf|92,?400|River referral/i;
 const dashboard=(id:string)=>{
  const old=id===A,name=old?"Cedar Shield":"Birch Guard",amount=old?81300:92400,member=roster.find(m=>m.id===id)!;
  return {...EMPTY,family:roster,activeMember:member,quality:{needsReview:0,referenceDocs:0,personalDocs:1},
   coverages:[{category:"Death",status:"covered",reviewRequired:false,amount,displayAmount:null,currency:"SGD",count:1,policyNames:[name],sources:[name],derived:false}],
   payAsks:[old?"Cedar only payment instruction":"Birch only payment instruction"],
   unclaimed:old?[{id:"elm",original_filename:"Elm Annex.pdf",product_name:"Elm Annex",insurer:"Cedar Shield",document_role:"personal_schedule",upload_choice:A,names:["Finch check"],nameNotes:["Amber rider"]}]:[]};
 };
 const coverage=(id:string,category="Death")=>{
  const old=id===A,name=old?"Cedar Shield":"Birch Guard",amount=old?"81300":"92400",member=roster.find(m=>m.id===id)!;
  return {member:{id,name:member.display_name},category,verdict:"covered",derived:[],reference:[],confirmed:[{id:name,policy_id:name,coverage_product_name:name,product_name:name,original_filename:old?"Cedar.pdf":"Birch.pdf",insurer:name,policy_number:null,document_role:"personal_schedule",document_authority_label:"Policy schedule",effective_date:null,source_page:old?19:8,evidence_verified:true,evidence_text:old?"Cedar only. Wrist referral required. Waiting 47 days.":"Birch only. River referral required.",notes:old?"Cedar only condition":"Birch only condition",amount,currency:"SGD"}]};
 };
 let routePerson=false;const routeRequests:string[]=[],coverageRouteRequests:string[]=[];
 await page.route("**/api/**",route=>{
  const u=new URL(route.request().url()),p=u.pathname,id=u.searchParams.get("familyMemberId")===B?B:A;
  if(p==="/api/dashboard")routeRequests.push(u.searchParams.get("familyMemberId")??"");
  if(p==="/api/coverage")coverageRouteRequests.push(u.searchParams.get("familyMemberId")??"");
  if(p==="/api/household")return json(route,{activeHouseholdId:"h1",memberships:[{householdId:"h1",role:"owner"}]});
  if(p==="/api/family")return json(route,{family:roster});
  if(p==="/api/dashboard")return json(route,dashboard(routePerson?id:A));
  if(p==="/api/coverage")return json(route,coverage(id,u.searchParams.get("category")??"Death"));
  if(p==="/api/policies")return json(route,{policies:[]});
  if(p==="/api/claims")return json(route,{claims:[]});
  return json(route,{});
 });
 // Deliberately make the synthetic transport deliver late responses even
 // after the real UI aborts. This is a browser-state test, not endpoint/auth proof.
 const install=()=>page.evaluate(()=>{
  const prior=window.fetch.bind(window);
  const queue:{path:string;id:string|null;category:string|null;poll:string|null;finish:(r:Response)=>void}[]=[];
  const w=window as unknown as {memberScopeQueue:typeof queue};w.memberScopeQueue=queue;
  window.fetch=(input,init)=>{
   const url=new URL(input instanceof Request?input.url:String(input),location.href);
   if(url.pathname!=="/api/dashboard"&&url.pathname!=="/api/coverage")return prior(input,init);
   return new Promise<Response>(finish=>queue.push({path:url.pathname,id:url.searchParams.get("familyMemberId"),category:url.searchParams.get("category"),poll:url.searchParams.get("poll"),finish}));
  };
 });
 const nextIndex=()=>page.evaluate(()=>(window as unknown as {memberScopeQueue:unknown[]}).memberScopeQueue.length);
 const wait=async(index:number,path:string,id:string,poll?:string)=>{
  await expect.poll(()=>page.evaluate(n=>{const q=(window as unknown as {memberScopeQueue:{path:string;id:string|null;poll:string|null}[]}).memberScopeQueue[n];return q?[q.path,q.id,q.poll]:null;},index)).toEqual([path,id,poll??null]);
 };
 const reply=async(i:number,body:unknown,status=200)=>page.evaluate(async x=>{
  (window as unknown as {memberScopeQueue:{finish:(r:Response)=>void}[]}).memberScopeQueue[x.i].finish(Response.json(x.body,{status:x.status}));
  await new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
 },{i,body,status});
 const malformed=async(i:number)=>page.evaluate(async n=>{
  (window as unknown as {memberScopeQueue:{finish:(r:Response)=>void}[]}).memberScopeQueue[n].finish(new Response("{invalid",{status:200,headers:{"Content-Type":"application/json"}}));
  await new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
 },i);
 const snapshot=(selector:string)=>page.locator(selector).evaluate(el=>{
  const copy=el.cloneNode(true) as HTMLElement;copy.querySelector(".member-strip")?.remove();return copy.innerHTML;
 });
 const noMarkers=async(selector:string,both=false)=>{const dom=await snapshot(selector);expect(dom).not.toMatch(oldMarker);if(both)expect(dom).not.toMatch(newMarker);};
 const homeReady=async()=>{await page.goto("/");await expect(page.getByTestId("home-cards")).toContainText("Cedar Shield");await expect(page.getByText("Cedar only payment instruction")).toBeVisible();await install();};
 const show=async(id:string)=>{await page.locator(".member-pill",{hasText:roster.find(m=>m.id===id)!.display_name}).click();};
 const poll=async()=>{await page.bringToFront();await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));};
 // Same-scope non-auth transient differs from scope/auth denial.
 await homeReady();let i=await nextIndex();await poll();await wait(i,"/api/dashboard",A,"1");await reply(i,{error:"temporary"},503);
 await expect(page.getByTestId("home-cards")).toContainText("Cedar Shield");await expect(page.getByText("Showing the last confirmed information.",{exact:false})).toBeVisible();
 for(const status of [401,403,409]){
  await homeReady();const first=await nextIndex();await show(B);await wait(first,"/api/dashboard",B);
  await expect(page.getByTestId("home-loading")).toBeVisible();await noMarkers(".dashboard-page");
  await expect(page.getByTestId("home-no-cards")).toHaveCount(0);
  await poll();await wait(first+1,"/api/dashboard",B,"1");
  await reply(first,dashboard(B));await reply(first+1,{error:"Access changed"},status);
  await expect(page.getByTestId("home-try-again")).toBeVisible();await noMarkers(".dashboard-page",true);
  await expect(page.locator(".member-pill:not(.add)")).toHaveCount(0);await expect(page.getByTestId("home-cards")).toHaveCount(0);
 }
 await homeReady();i=await nextIndex();await poll();await wait(i,"/api/dashboard",A,"1");await show(B);await wait(i+1,"/api/dashboard",B);
 await reply(i+1,dashboard(B));await expect(page.getByTestId("home-cards")).toContainText("Birch Guard");await reply(i,dashboard(A));await noMarkers(".dashboard-page");
 await expect(page.getByTestId("home-cards")).toContainText("Birch Guard");

 // Same retained Coverage component via actual history API; member and
 // category changes happen at render time before passive effects settle.
 await page.goto("/coverage?member="+A+"&category=Death");
 await expect(page.getByTestId("cover-summary")).toContainText("Cedar Shield");
 await expect(page.locator(".evidence-card")).toContainText("Cedar Shield");await install();
 const select=async(id:string,category="Death")=>{
  const n=await nextIndex();await page.evaluate(x=>history.pushState(null,"","/coverage?member="+x.id+"&category="+encodeURIComponent(x.category)),{id,category});
  await wait(n,"/api/dashboard",id,"1");await wait(n+1,"/api/coverage",id);
  return {dashboard:n,coverage:n+1};
 };
 const accept=async(req:{dashboard:number;coverage:number},id:string,category="Death")=>{
  const d=dashboard(id);d.coverages[0].category=category;
  await reply(req.dashboard,d);await reply(req.coverage,coverage(id,category));
 };
 const root=".cover-detail-page";
 for(const status of [401,403,409])for(const denied of ["dashboard","coverage"] as const)for(const failedFirst of [true,false]){
  const req=await select(B);await noMarkers(root);
  await expect(page.getByTestId("cover-summary")).toHaveCount(0);
  const allowed=denied==="coverage"?"dashboard":"coverage";
  const goodBody=allowed==="coverage"?coverage(B):dashboard(B);
  if(failedFirst){await reply(req[denied],{error:"Access changed"},status);await noMarkers(root,true);await expect(page.locator(root+" .evidence-card")).toHaveCount(0);await reply(req[allowed],goodBody);}
  else{await reply(req[allowed],goodBody);await noMarkers(root,true);await expect(page.locator(root+" .evidence-card")).toHaveCount(0);await reply(req[denied],{error:"Access changed"},status);}
  await expect(page.locator(root+" .alert.error")).toBeVisible();await noMarkers(root,true);
  await expect(page.locator(root+" .evidence-card")).toHaveCount(0);
  const restored=await select(A);await accept(restored,A);await expect(page.getByTestId("cover-summary")).toContainText("Cedar Shield");
 }
 // A successful HTTP status does not establish authority when its JSON is invalid.
 for(const denied of ["dashboard","coverage"] as const)for(const malformedFirst of [true,false])for(const badShape of denied==="coverage"?[false,true,"member"]:[false,true]){
  const req=await select(B);await noMarkers(root,true);
  const allowed=denied==="coverage"?"dashboard":"coverage";
  const goodBody=allowed==="coverage"?coverage(B):dashboard(B);
  const bad=()=>badShape==="member"?reply(req[denied],{...coverage(B),member:{id:B,name:{invalid:"not display text"}}}):badShape?reply(req[denied],denied==="dashboard"?{activeMember:{id:B},coverages:[null]}:{member:{id:B},category:"Death",verdict:"invalid"}):malformed(req[denied]);
  if(malformedFirst){await bad();await noMarkers(root,true);await expect(page.locator(root+" .evidence-card")).toHaveCount(0);await reply(req[allowed],goodBody);}
  else{await reply(req[allowed],goodBody);await noMarkers(root,true);await expect(page.locator(root+" .evidence-card")).toHaveCount(0);await bad();}
  await expect(page.locator(root+" .alert.error")).toBeVisible();await noMarkers(root,true);
  await expect(page.getByTestId("cover-summary")).toHaveCount(0);await expect(page.locator(root+" .evidence-card")).toHaveCount(0);
  const restored=await select(A);await accept(restored,A);await expect(page.getByTestId("cover-summary")).toContainText("Cedar Shield");
 }
 // A fresh same-scope detail is still useful after a transient date
 // service failure, but its old summary/total is never reused.
 const transient=await select(B);await reply(transient.dashboard,{error:"temporary"},503);await reply(transient.coverage,coverage(B));
 await expect(page.locator(root+" .evidence-card")).toContainText("Birch Guard");await expect(page.getByTestId("cover-summary")).toHaveCount(0);await noMarkers(root);
 await expect(page.getByText("couldn’t check its dates",{exact:false})).toBeVisible();
 const wrong=await select(A,"Travel");await reply(wrong.dashboard,dashboard(A));await reply(wrong.coverage,coverage(A,"Death"));
 await expect(page.locator(root+" .alert.error")).toBeVisible();await noMarkers(root,true);
 const b=await select(B);await noMarkers(root);await accept(b,B);await expect(page.getByTestId("cover-summary")).toContainText("Birch Guard");
 const stale=await select(A),latest=await select(B,"Travel");
 await accept(latest,B,"Travel");await expect(page.getByTestId("cover-summary")).toContainText("Birch Guard");
 await accept(stale,A);await noMarkers(root);await expect(page.getByRole("heading",{level:1})).toHaveText("Travel");

 // Mixed null rows cannot destroy a separately valid current sibling or
 // create an incomplete total or false gap. Preserve the earlier strict
 // null-only malformed200 guards and all both-order denial controls.
 await homeReady();i=await nextIndex();await show(B);await wait(i,"/api/dashboard",B);
 const partial=dashboard(B),otherCard={...partial.coverages[0],category:"Travel",policyNames:["Unknown travel source"],sources:{length:1}};
 await reply(i,{...partial,coverages:[...partial.coverages.map(c=>({...c,gapNote:"Unsafe gap claim",jointNote:"Unsafe joint claim"})),null,otherCard],payAsks:[{unsafe:"unknown"}],reminders:[null],unclaimed:[null]});
 await expect(page.getByTestId("home-cards")).toContainText("Birch Guard");await noMarkers(".dashboard-page");
 await expect(page.getByTestId("home-cards")).not.toContainText(/Travel|Unknown travel source|Unsafe gap claim|Unsafe joint claim/);
 await expect(page.getByTestId("home-partial-coverage")).toBeVisible();await expect(page.getByTestId("home-gaps")).toHaveCount(0);
 await expect(page.getByTestId("home-policy-dates")).toHaveCount(0);await expect(page.getByText("Birch only payment instruction")).toHaveCount(0);
 const malformedOnly=await nextIndex();await poll();await wait(malformedOnly,"/api/dashboard",B,"1");
 await reply(malformedOnly,{...partial,coverages:[...partial.coverages,{category:null,status:"covered",policyNames:["Poison"]}]});
 await expect(page.getByTestId("home-cards")).toContainText("Birch Guard");await expect(page.getByTestId("home-partial-coverage")).toBeVisible();
 await expect(page.getByTestId("home-cards")).not.toContainText("Poison");await noMarkers(".dashboard-page");
 const onlyNull=await nextIndex();await poll();await wait(onlyNull,"/api/dashboard",B,"1");await reply(onlyNull,{...partial,coverages:[null,otherCard]});
 await expect(page.getByTestId("home-try-again")).toBeVisible();await noMarkers(".dashboard-page",true);
 await page.goto("/coverage?member="+A+"&category=Death");await expect(page.getByTestId("cover-summary")).toContainText("Cedar Shield");await install();
 for(const detailFirst of [true,false]){
  const req=await select(B),detail=coverage(B),row=detail.confirmed[0];
  const bad=(id:string,changes:object)=>({...row,id,coverage_product_name:"Unsafe sibling "+id,...changes});
  const mixed={...detail,confirmed:[{...row,endedText:"15 Jan 2026"},null,
    bad("unverified",{evidence_verified:false,amount:"not-money"}),
    bad("invalid-quote",{evidence_text:{unsafe:"object"}}),
    bad("no-source",{source_page:null,evidence_text:null}),
    bad("invalid-amount",{amount:"not-money"}),
    bad("invalid-currency",{currency:"BAD"}),
    bad("invalid-period",{period:"century"}),
    bad("invalid-page",{source_page:0}),
    bad("invalid-id",{id:""}),
    bad("invalid-note",{notes:{unsafe:"object"}})],table:[null],derived:[null],reference:[null]};
  if(detailFirst){await reply(req.coverage,mixed);await noMarkers(root,true);await reply(req.dashboard,dashboard(B));}
  else{await reply(req.dashboard,dashboard(B));await noMarkers(root,true);await reply(req.coverage,mixed);}
  await expect(page.locator(root+" .evidence-card")).toContainText("Birch Guard");await expect(page.locator(root+" .evidence-card")).toHaveCount(1);
  await expect(page.getByTestId("trip-ended-row")).toContainText("15 Jan 2026");
  await expect(page.locator(root+" .lead")).toContainText("Other details are unavailable.");await expect(page.getByTestId("cover-summary")).toHaveCount(0);await noMarkers(root);
  await expect(page.locator(root)).not.toContainText(/Unsafe sibling|No separate product info was needed/);
  const restored=await select(A);await accept(restored,A);await expect(page.getByTestId("cover-summary")).toContainText("Cedar Shield");
 }
 const objectOnly=await select(B),cleanObject=coverage(B);
 await reply(objectOnly.coverage,{...cleanObject,confirmed:[{id:"poison",coverage_product_name:"Poison",amount:"99999",currency:"SGD",evidence_verified:"false",source_page:-1},...cleanObject.confirmed]});
 await noMarkers(root,true);
 const poisonDashboard=dashboard(B);await reply(objectOnly.dashboard,{...poisonDashboard,coverages:poisonDashboard.coverages.map(c=>({...c,amount:99999,policyNames:["Poison"],sources:["Poison"]}))});
 await expect(page.locator(root+" .evidence-card")).toHaveCount(1);
 await expect(page.locator(root+" .evidence-card")).toContainText("Birch Guard");
 await expect(page.locator(root)).not.toContainText(/Poison|99,999|Page -1|Confirmed in your own document/);
 await expect(page.getByTestId("cover-summary")).toHaveCount(0);await expect(page.locator(root+" .evidence-amount")).toHaveCount(0);
 const backFromObject=await select(A);await accept(backFromObject,A);await expect(page.getByTestId("cover-summary")).toContainText("Cedar Shield");
 const missingFilename=await select(B),filenameInput=coverage(B);
 await reply(missingFilename.coverage,{...filenameInput,confirmed:[{...filenameInput.confirmed[0],id:"bad-filename",policy_id:"bad-filename-policy",coverage_product_name:null,product_name:null,original_filename:null},...filenameInput.confirmed]});
 await reply(missingFilename.dashboard,dashboard(B));await expect(page.locator(root+" .evidence-card")).toHaveCount(1);await expect(page.locator(root+" .evidence-card")).toContainText("Birch Guard");await expect(page.locator(root+" .evidence-card")).toContainText("Source on file · amount not confirmed");await expect(page.locator(root+" .evidence-amount")).toHaveCount(0);await expect(page.getByTestId("cover-summary")).toHaveCount(0);
 const filenameRestored=await select(A),filenamePositive=coverage(A);
 await reply(filenameRestored.dashboard,dashboard(A));await reply(filenameRestored.coverage,{...filenamePositive,confirmed:[{...filenamePositive.confirmed[0],coverage_product_name:null,product_name:null,original_filename:"Cedar Shield.pdf"}]});
 await expect(page.getByTestId("cover-summary")).toContainText("Cedar Shield");await expect(page.locator(root+" .evidence-card strong")).toHaveText("Cedar Shield");await expect(page.locator(root+" .evidence-card")).toContainText("Confirmed in your own document");await expect(page.locator(root+" .evidence-amount")).toHaveCount(1);
 const noAmount=await select(B),sourceOnly=coverage(B);
 await reply(noAmount.coverage,{...sourceOnly,confirmed:[{...sourceOnly.confirmed[0],amount:null,currency:null,period:null,evidence_text:"Birch only policy wording without an amount."},null]});
 await reply(noAmount.dashboard,dashboard(B));
 await expect(page.locator(root+" .evidence-card")).toContainText("Birch Guard");await expect(page.locator(root+" .evidence-amount")).toHaveCount(0);
 await expect(page.getByTestId("cover-summary")).toHaveCount(0);await noMarkers(root);
 const backFromSource=await select(A);await accept(backFromSource,A);await expect(page.getByTestId("cover-summary")).toContainText("Cedar Shield");
 const ambiguousMoney=await select(B),ambiguous=coverage(B),own=ambiguous.confirmed[0];
 await reply(ambiguousMoney.coverage,{...ambiguous,confirmed:[
  {...own,id:"wrong-number",amount:"99999",currency:"SGD",evidence_text:"Death benefit S$1,000",notes:"Unsafe amount claim",document_authority_label:"Unsafe authority claim"},
  {...own,id:"wrong-currency",amount:"1000",currency:"USD",evidence_text:"Death benefit S$1,000",endedText:"15 Jan 2026"},null]});
 await reply(ambiguousMoney.dashboard,dashboard(B));
 await expect(page.locator(root+" .evidence-card")).toHaveCount(2);
 await expect(page.locator(root+" .evidence-amount")).toHaveCount(0);
 await expect(page.locator(root+" .evidence-badge").filter({hasText:"Source on file · amount not confirmed"})).toHaveCount(2);
 await expect(page.locator(root+" .evidence-card").first().locator("blockquote")).toHaveText("“Death benefit S$1,000”");
 await expect(page.getByTestId("trip-ended-row")).toContainText("15 Jan 2026");
 await expect(page.locator(root)).not.toContainText(/99,999|USD|Unsafe amount claim|Unsafe authority claim/);
 await expect(page.getByTestId("cover-summary")).toHaveCount(0);
 const backFromAmbiguous=await select(A);await accept(backFromAmbiguous,A);await expect(page.getByTestId("cover-summary")).toContainText("Cedar Shield");
 const nullDetail=await select(B),badDetail=coverage(B);await reply(nullDetail.coverage,{...badDetail,confirmed:[null,{...badDetail.confirmed[0],amount:"not-money"}]});await reply(nullDetail.dashboard,dashboard(B));
 await expect(page.locator(root+" .alert.error")).toBeVisible();await noMarkers(root,true);

 // Actual Back-to-Home route intent overrides conflicting local device
 // memory only after a matching authorized Home response, never a default.
 routePerson=true;await page.goto("/coverage?member="+B+"&category=Death");
 await expect(page.getByTestId("cover-summary")).toContainText("Birch Guard");
 await page.evaluate(id=>localStorage.setItem("dearpolicy.lastPerson",id),A);
 const requestAt=routeRequests.length;
 await page.getByRole("link",{name:"← Home"}).click();
 await expect(page.getByTestId("home-cards")).toContainText("Birch Guard");await noMarkers(".dashboard-page");
 expect(routeRequests.slice(requestAt)).toContain(B);
 const pushAt=routeRequests.length;
 await page.evaluate(id=>history.pushState(null,"","/?familyMemberId="+id),A);
 await expect(page.getByTestId("home-cards")).toContainText("Cedar Shield");expect(routeRequests.slice(pushAt)).toContain(A);
 await page.evaluate(id=>history.pushState(null,"","/?familyMemberId="+id),B);
 await expect(page.getByTestId("home-cards")).toContainText("Birch Guard");await noMarkers(".dashboard-page");
 await expect.poll(()=>page.evaluate(()=>localStorage.getItem("dearpolicy.lastPerson"))).toBe(B);
 routePerson=false;await page.evaluate(id=>localStorage.setItem("dearpolicy.lastPerson",id),A);
 await page.goto("/?familyMemberId="+B);await expect(page.getByTestId("home-try-again")).toBeVisible();await noMarkers(".dashboard-page",true);
 expect(await page.evaluate(()=>localStorage.getItem("dearpolicy.lastPerson"))).toBe(A);
 const malformedAt=routeRequests.length;
 await page.goto("/?familyMemberId="+B+"&familyMemberId="+A);await expect(page.getByRole("link",{name:"Open Home",exact:true})).toBeVisible();
 await noMarkers(".dashboard-page",true);expect(routeRequests.slice(malformedAt)).toEqual([]);
 const coverageRequests=routeRequests.length,detailRequests=coverageRouteRequests.length;
 await page.goto("/coverage?member="+B+"&member="+A+"&category=Death");
 await expect(page.locator(".cover-detail-page").getByRole("alert")).toContainText("could not be confirmed");await expect(page.locator(".evidence-card")).toHaveCount(0);
 expect(routeRequests.slice(coverageRequests)).toEqual([]);expect(coverageRouteRequests.slice(detailRequests)).toEqual([]);
 await page.goto("/coverage?member="+B+"&category=Death&category=Travel");
 await expect(page.locator(".cover-detail-page").getByRole("alert")).toContainText("could not be confirmed");await expect(page.locator(".evidence-card")).toHaveCount(0);
 expect(routeRequests.slice(coverageRequests)).toEqual([]);expect(coverageRouteRequests.slice(detailRequests)).toEqual([]);
}

test("Remembered removed person offers only manual Home recovery, including superseded reads",async({page})=>{
 const A="10000000-0000-4000-8000-000000000001",B="20000000-0000-4000-8000-000000000002",missing="40000000-0000-4000-8000-000000000004";
 const roster=[{id:A,display_name:"Fern Vale",relationship:"self",policy_count:1,cover_count:1},{id:B,display_name:"Robin Lake",relationship:"child",policy_count:1,cover_count:1}];
 const dashboard=(id:string)=>{
  const old=id===A,name=old?"Cedar Shield":"Birch Guard";
  return {...EMPTY,family:roster,activeMember:roster.find(m=>m.id===id),quality:{needsReview:0,referenceDocs:0,personalDocs:1},
   coverages:[{category:"Death",status:"covered",reviewRequired:false,amount:old?81300:92400,displayAmount:null,currency:"SGD",count:1,policyNames:[name],sources:[name],derived:false}],
   payAsks:[name+" payment instruction"]};
 };
 const memory="dearpolicy.lastPerson";
 let heldId:string|null=null;
 const reads:{id:string|null;poll:boolean}[]=[];
 const deferred:{id:string;poll:boolean;route:Route;release:()=>void;responded:boolean}[]=[];
 await page.route("**/api/**",route=>{
  const u=new URL(route.request().url()),p=u.pathname,id=u.searchParams.get("familyMemberId"),poll=u.searchParams.get("poll")==="1";
  if(p==="/api/household")return json(route,{activeHouseholdId:"h1",memberships:[{householdId:"h1",role:"owner"}]});
  if(p==="/api/family")return json(route,{family:roster});
  if(p==="/api/dashboard"){
   reads.push({id,poll});
   if(heldId!==null&&id===heldId)return new Promise<void>(release=>deferred.push({id,poll,route,release,responded:false}));
   return json(route,dashboard(id===B?B:A));
  }
  return json(route,{});
 });
 const tick=()=>page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
 const remember=(id:string)=>page.evaluate(x=>localStorage.setItem(x.key,x.id),{key:memory,id});
 const memoryValue=()=>page.evaluate(key=>localStorage.getItem(key),memory);
 const pending=(poll:boolean)=>deferred.filter(x=>x.id===heldId&&x.poll===poll&&!x.responded);
 const waitGroup=async(poll:boolean)=>{await expect.poll(()=>pending(poll).length).toBeGreaterThan(0);await tick();};
 const releaseGroup=async(poll:boolean,status:number)=>{
  // Strict development mode can issue more than one opening request.
  // Release every matching deferred response, not just the first one.
  for(const x of pending(poll)){
   x.responded=true;
   await x.route.fulfill({status,contentType:"application/json",body:JSON.stringify({error:"Person unavailable"})});x.release();
  }
  await tick();
 };
 const openHome=page.getByRole("button",{name:"Open Home",exact:true}),retry=page.getByTestId("home-try-again");
 const noPrivate=async()=>{
  const dom=await page.locator(".dashboard-page").innerHTML();
  expect(dom).not.toMatch(/Cedar Shield|Birch Guard|Fern Vale|Robin Lake|81,?300|92,?400|payment instruction/i);
  await expect(page.locator(".member-pill:not(.add)")).toHaveCount(0);
  await expect(page.getByTestId("home-cards")).toHaveCount(0);
 };
 const finish=async(status:number,manual:boolean)=>{
  const target=manual?openHome:retry;
  // Drain any late StrictMode/visibility request within a bounded barrier.
  await expect.poll(async()=>{
   await releaseGroup(false,status);await releaseGroup(true,status);
   return await target.isVisible()&&pending(false).length===0&&pending(true).length===0;
  },{timeout:5000}).toBe(true);
  await expect(manual?retry:openHome).toHaveCount(0);await noPrivate();
 };
 const visible=async()=>{await page.bringToFront();await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));};
 const recover=async()=>{
  heldId=null;await openHome.click();await expect(page.getByTestId("home-cards")).toContainText("Cedar Shield");
  expect(await memoryValue()).toBeNull();
 };
 await page.goto("/");await expect(page.getByTestId("home-cards")).toContainText("Cedar Shield");
 // Both reply orders: an implicit remembered opening gets superseded by a
 // visibility refresh. No old evidence and no automatic default request.
 for(const pollFirst of [true,false]){
  await remember(missing);heldId=missing;const start=reads.length;
  await page.goto("/");await waitGroup(false);await visible();await waitGroup(true);
  await releaseGroup(pollFirst,404);await releaseGroup(!pollFirst,404);
  await finish(404,true);expect(reads.slice(start).every(x=>x.id===missing)).toBe(true);
  expect(await memoryValue()).toBe(missing);await recover();
 }
 // The same implicit person was already successfully authorized, then
 // removed while away; provenance must survive that successful response.
 await remember(B);await page.goto("/");await expect(page.getByTestId("home-cards")).toContainText("Birch Guard");
 heldId=B;const removedAt=reads.length;await visible();await waitGroup(true);await finish(404,true);
 expect(reads.slice(removedAt).every(x=>x.id===B)).toBe(true);expect(await memoryValue()).toBe(B);
 // A later authority denial clears an earlier 404 recovery, never default.
 await visible();await waitGroup(true);await finish(403,false);
 await visible();await waitGroup(true);await finish(404,true);await recover();
 // An explicitly requested person or picker selection is not device-memory
 // recovery, even when the server returns 404.
 await remember(A);heldId=missing;const explicitAt=reads.length;
 await page.goto("/?familyMemberId="+missing);await waitGroup(false);await finish(404,false);
 expect(await memoryValue()).toBe(A);expect(reads.slice(explicitAt).every(x=>x.id===missing)).toBe(true);
 heldId=null;
 for(const status of [401,403,409]){
  await remember(B);await page.goto("/");await expect(page.getByTestId("home-cards")).toContainText("Birch Guard");
  heldId=B;const at=reads.length;await visible();await waitGroup(true);await finish(status,false);
  expect(reads.slice(at).every(x=>x.id===B)).toBe(true);heldId=null;
 }
 await remember(A);await page.goto("/");await expect(page.getByTestId("home-cards")).toContainText("Cedar Shield");
 heldId=B;const switchAt=reads.length;
 await page.locator(".member-pill",{hasText:"Robin Lake"}).click();await waitGroup(false);await finish(404,false);
 expect(reads.slice(switchAt).every(x=>x.id===B)).toBe(true);heldId=null;
});
