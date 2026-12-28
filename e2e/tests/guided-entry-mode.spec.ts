import { test, expect, type Page, type Route } from "@playwright/test";

// Entry-only synthetic presentation: no external HTTP(S) or provider/real API traffic.
// Every API call that can occur on these screens is fixture-routed below.
const outbound = new WeakMap<Page,string[]>();
test.beforeEach(async ({page,baseURL}) => {
 const seen:string[]=[];outbound.set(page,seen);
 const origin=new URL(baseURL??"http://localhost:3200").origin;
 page.on("request",request=>{const url=new URL(request.url());if(/^https?:$/.test(url.protocol)&&url.origin!==origin)seen.push(url.origin);});
 await page.route("**/*",async route=>{const url=new URL(route.request().url());if(/^https?:$/.test(url.protocol)&&url.origin!==origin)return route.abort("blockedbyclient");return route.fallback();});
});
test.afterEach(async ({page})=>{expect(outbound.get(page)??[]).toEqual([]);});


/** Run only against dedicated synthetic Next.js instance with DEARPOLICY_BETA_GUIDED_FACTS=1.
 * The layout reads the real server-owned flag; only household/document APIs are mocked.
 * If started in legacy mode this test intentionally FAILS; no skipped gates. */
const H="63000000-0000-4000-8000-000000000001", P="63000000-0000-4000-8000-000000000010";
const person={id:P,display_name:"Avery Example",preferred_name:"Avery",relationship:"self",policy_count:1,cover_count:1,date_of_birth:"1984-06-01",sex:"unspecified"};
const doc=(ready:boolean)=>({id:"63000000-0000-4000-8000-000000000101",product_name:"Example policy",original_filename:"synthetic-policy.pdf",insurer:"Example Insurer",policy_number:"SYN-1",group_policy_number:null,policy_type:"Life",document_role:"personal_schedule",personal_coverage_confirmed:true,document_authority:1,document_authority_label:"Personal schedule",needs_review:false,review_reason:null,processing_status:ready?"ready":"extracting",processing_stage:ready?"ready":"reading",processing_progress:ready?100:50,processing_message:ready?null:"Reading page 1 of 2",quarantine_status:"scan_clean",scan_result_detail:null,page_count:2,processing_error:null,created_at:"2026-12-20T00:00:00Z",linked_people:[{id:P,name:"Avery Example",source:"upload"}],detected_people:[],tier_options:[],named_tiers:[]});
const json=(route:Route,body:unknown,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(body)});
async function mock(page:Page,{empty=false,ready=true}:{empty?:boolean;ready?:boolean}={}){
 const state={empty,ready,unexpected:[] as string[]};
 await page.route("**/api/**",async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,m=req.method();
  if(p==="/api/chat"||p.startsWith("/api/chat/jobs/")||(p==="/api/chat/history"||p.startsWith("/api/chat/history/"))||p==="/api/claims"||p.startsWith("/api/claims/")){state.unexpected.push(p);return json(route,{error:"Held"},409);}
  if(p==="/api/chat/guided"&&m==="POST"){state.unexpected.push(p);return json(route,{error:"No lookup was requested"},409);}
  if(p==="/api/chat/guided"&&m==="GET")return json(route,{enabled:true,householdId:H,owner:true,people:[{id:P,name:"Avery Example"}],topics:[{id:"life_limit",label:"Life insurance sum assured"}]});
  if(p==="/api/household")return json(route,{activeHouseholdId:H,activeHouseholdName:"Example household",activeHouseholdCurrency:"SGD",memberships:[{householdId:H,userId:"test-owner",role:"owner"}]});
  if(p==="/api/family")return json(route,{householdId:H,family:state.empty?[]:[person],profile:{sexField:true}});
  if(p==="/api/dashboard")return json(route,{family:state.empty?[]:[person],activeMember:state.empty?null:person,coverages:[],premiums:{monthly:null,annual:null,items:[]},reminders:[],unclaimed:[],quality:{needsReview:0,referenceDocs:0,personalDocs:state.empty?0:1}});
  if(p==="/api/policies")return json(route,{householdId:H,documentSafetyMode:"malware_scan",policies:state.empty?[]:[doc(state.ready)]});
  if(p==="/api/coverage")return json(route,{member:{id:P,name:"Avery Example"},category:"Death",confirmed:[],derived:[],reference:[],verdict:"not_found"});
  return json(route,{});
 });
 return state;
}
for(const width of [320,390,1280]){
 test("guided Home keeps a single factual entry with no free text "+width,async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.addInitScript(()=>localStorage.setItem("dearpolicy.homeSeen","1"));
  const state=await mock(page);
  await page.goto("/");
  if(width<500)await page.addStyleTag({content:"html { font-size: 200%; }"});
  const panel=page.getByTestId("home-ask"),link=panel.getByRole("link",{name:"Check a policy fact"});
  await expect(link).toBeVisible();
  await expect(panel.locator("textarea, input, form")).toHaveCount(0);
  await expect(panel.getByText("Open-ended chat and claim estimates aren’t available in this beta.")).toBeVisible();
  await expect(page.locator('a[href*="ask="]')).toHaveCount(0);
  await expect(link).toHaveAttribute("href","/chat?member="+P);
  await link.focus();await expect(link).toBeFocused();
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
  await link.click();await expect(page.getByTestId("guided-ask")).toBeVisible();
  await expect(page.getByLabel("Whose policy?")).toHaveValue(P);
  expect(new URL(page.url()).search).toBe("?member="+P);
  await expect(page.locator("textarea")).toHaveCount(0);
  expect(state.unexpected).toEqual([]);
 });
}
test("guided first-run, Documents ready, Coverage and old claim routes stay honest",async({page})=>{
 const state=await mock(page,{empty:true,ready:false});
 await page.goto("/");
 const steps=page.getByTestId("empty-portfolio");await expect(steps).toContainText("Check a policy fact");
 await expect(steps).not.toContainText("car accident");
 await expect(page.locator("textarea#home-ask-input")).toHaveCount(0);
 state.empty=false; await page.goto("/policies");
 const card=page.locator("#doc-63000000-0000-4000-8000-000000000101");
 await expect(card.getByText("Example policy",{exact:true})).toBeVisible();
 const progress=card.locator('.document-progress[aria-live="polite"]');
 await expect(progress).toBeVisible();
 await expect(progress.locator("strong")).toHaveText("Reading this document…");
 await expect(card.getByTestId("document-status")).toHaveCount(0);
 state.ready=true;
 await expect(progress).toHaveCount(0);
 await expect(card.getByTestId("document-status")).toHaveText("Ready");
 await expect(page.getByRole("link",{name:"Check a listed policy fact →"})).toHaveAttribute("href","/chat");
 await expect(page.getByText("Ask anything about them →")).toHaveCount(0);
 await page.goto("/coverage?member="+P+"&category=Death");
 await expect(page.getByRole("link",{name:/Check a listed policy fact/})).toHaveAttribute("href","/chat?member="+P);
 await expect(page.getByText(/apply the relevant claim wording/)).toHaveCount(0);
 for(const path of ["/claims","/claims/63000000-0000-4000-8000-000000000199"]){
  await page.goto(path);await expect(page.getByTestId("guided-claims-unavailable")).toBeVisible();
  await expect(page.getByText(/claim estimates aren’t available/)).toBeVisible();
  await expect(page.getByRole("link",{name:"Household settings"})).toHaveAttribute("href","/household");
  await expect(page.getByText(/Pick up where you left off/)).toHaveCount(0);
  await expect(page.locator('input[type="file"], textarea')).toHaveCount(0);
 }
 expect(state.unexpected).toEqual([]);
});
test.describe("signed-out public entry",()=>{
 test.use({baseURL:process.env.E2E_GUIDED_PUBLIC_BASE_URL??"http://localhost:3201"});
test("guided public copy offers only fictional fixed-topic examples",async({page})=>{
 await page.goto("/");
 await expect(page.getByTestId("landing")).toContainText("Open-ended chat and claim estimates aren’t available.");
 const hero=page.locator(".landing-hero-proof");
 await expect(hero).toContainText("Critical illness");
 await expect(hero).toContainText("Named illnesses");
 await expect(hero).toContainText("in the policy");
 await expect(hero).toContainText("As listed in the schedule.");
 await expect(hero).toContainText("Illustration · invented details");
 await expect(hero).toContainText("Harbourline CI Protect");
 await expect(hero).toContainText("Policy schedule · Page 1");
 await expect(hero).not.toContainText(/HospitalCare|Hospital cash|From day 2|30 days a year|[$€£¥]/);
 await expect(page.getByTestId("landing-sign-up")).toHaveText("Invited? Get started");
 await expect(page.getByTestId("landing-sign-up")).toHaveAttribute("href","/signup");
 await expect(page.getByTestId("pricing-start-free")).toHaveText("Invited? Get started");
 await expect(page.getByTestId("pricing-start-free")).toHaveAttribute("href","/signup");
 await expect(page.getByRole("tab",{name:"Life sum assured"})).toBeVisible();
 const demo=page.getByTestId("landing-demo");
 await expect(demo.locator("textarea,input,form,.landing-demo-composer,.landing-play-demo")).toHaveCount(0);
 await expect(demo.getByRole("tab",{name:"Life sum assured"})).toHaveAttribute("aria-selected","true");
 await expect(demo.getByRole("tabpanel")).toContainText("S$200,000");
 await expect(demo.getByRole("tabpanel")).toContainText("Harbourline Life Protect · Policy schedule · page 1");
 await expect(demo.locator('.landing-source-stack .landing-doc')).toHaveAttribute("data-card","life");
 await demo.getByRole("tab",{name:"Life sum assured"}).focus();
 await page.keyboard.press("ArrowRight");
 await expect(demo.getByRole("tab",{name:"Critical illness"})).toBeFocused();
 await expect(demo.getByRole("tab",{name:"Critical illness"})).toHaveAttribute("aria-selected","true");
 await expect(demo.getByRole("tabpanel")).toContainText("S$150,000");
 await expect(demo.locator('.landing-source-stack .landing-doc')).toHaveAttribute("data-card","ci");
 await expect(page.getByRole("tab",{name:"Broken wrist"})).toHaveCount(0);
 await expect(page.getByRole("tab",{name:"Days in hospital"})).toHaveCount(0);
 await page.getByRole("tab",{name:"Cancellation terms"}).click();
 await expect(page.getByRole("tabpanel")).toContainText("can’t confirm cancellation terms");
 await expect(demo.locator(".landing-source-stack .landing-doc")).toHaveCount(0);
 await expect(demo.locator(".landing-source-missing")).toContainText("No confirmed source");
 await expect(demo.getByRole("tabpanel")).toContainText("No confirmed source in this example");
 await expect(demo.locator("textarea,input,form,.landing-demo-composer,.landing-play-demo")).toHaveCount(0);
 await expect(page.getByTestId("landing-pricing")).not.toContainText("questions a month");
 await expect(page.getByTestId("landing-pricing")).not.toContainText("enquiries a month");
 await expect(page.getByTestId("landing-pricing")).toContainText("Selected policy topics");
 await page.getByText("Plus and Family",{exact:false}).click();
 await expect(page.getByTestId("landing-pricing")).toContainText("Paid plans aren’t available in the guided beta.");
 await expect(page.getByTestId("landing-pricing").locator('[data-testid^="pricing-soon-"]')).toHaveCount(0);
 await expect(page.getByTestId("landing")).toContainText("Guided checks use the currency explicitly printed in the policy.");
 await expect(page.getByTestId("landing")).not.toContainText("we use the currency you choose");
 // Existing signed-out public smoke includes the three actual Learn guides.
 for(const [slug,copy] of [
  ["making-a-claim","When guided checks are available, choose a person and a listed policy topic."],
  ["reading-answers","A printed benefit is not a promise of payment."],
  ["how-amounts-work","When guided checks are available in DearPolicy, they show confirmed printed facts, not worked scenarios or claim estimates."],
 ] as const){
  await page.goto("/learn/"+slug);
  const guide=page.getByTestId("learn-guide");
  await expect(guide).toBeVisible();
  await expect(guide).toContainText(copy);
  await expect(page.getByTestId("learn-notice")).toContainText("General education only");
  await expect(guide).not.toContainText("Ask DearPolicy about what happened.");
  await expect(guide).not.toContainText("DearPolicy shows the first two");
  await expect(guide).not.toContainText("When you describe a scenario, it may show a worked illustration.");
  if(slug!=="how-amounts-work")await expect(guide).toContainText("Open-ended chat and claim estimates are not available in the guided beta.");
 }
 // Confirm the operator/contact draft has not become public.
 for(const [path,testId] of [["/privacy","privacy-notice"],["/terms","terms-of-use"]] as const){
  await page.goto(path);
  await expect(page.getByRole("heading",{name:"We couldn’t find that page.",exact:true})).toBeVisible();
  await expect(page.getByTestId(testId)).toHaveCount(0);
  await expect(page.getByText("DearPolicy Pte Ltd, based in Singapore.",{exact:false})).toHaveCount(0);
 }
});
});
