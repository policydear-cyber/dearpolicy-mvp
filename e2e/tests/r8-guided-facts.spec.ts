/** Guided document facts UI with synthetic API responses. This is presentation
 * testing only; actual authorization/source proof is mandatory in PGlite. */
import { test,expect,type Page,type Route } from "@playwright/test";
const A="63000000-0000-4000-8000-000000000001",AV="63000000-0000-4000-8000-000000000010",ROW="63000000-0000-4000-8000-000000000011",CUR="63000000-0000-4000-8000-000000000101",HIST="63000000-0000-4000-8000-000000000199";
const mode=(owner=false)=>({enabled:true,householdId:A,owner,people:[{id:AV,name:"Avery Example"},{id:ROW,name:"Rowan Example"}],topics:[{id:"life_limit",label:"Life insurance sum assured"},{id:"critical_illness_limit",label:"Critical illness limit"},{id:"accident_limit",label:"Personal accident limit"},{id:"cancellation_terms",label:"Cancellation terms"}]});
const json=(route:Route,body:unknown,status=200)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(body)});
async function mock(page:Page,owner=false,badMode=false,badResult=false){
 const posts:unknown[]=[],unexpected:string[]=[],deletes:unknown[]=[];let malformedMode=badMode,deleted=false;
 await page.route("**/api/**",async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,method=req.method();
  if(p==="/api/health")return json(route,{ok:true,hosted:true});
  if(p==="/api/household")return json(route,{activeHouseholdId:A,memberships:[{householdId:A,role:owner?"owner":"member"}]});
  if(p==="/api/chat/guided"&&method==="GET")return json(route,malformedMode?{}:mode(owner));
  if(p==="/api/chat/guided"&&method==="POST"){
   const body=req.postDataJSON();posts.push(body);
   if(badResult)return json(route,{status:"answer",message:"Malformed synthetic response",facts:[{kind:"printed_limit",document:"Fixture",page:1,excerpt:"Printed line",policyId:CUR}]});
   return json(route,posts.length===1?{status:"answer",message:"This amount is printed in the document version on file. It is not a claim estimate.",facts:[{kind:"printed_limit",document:"Fixture EquaLife",page:1,excerpt:"Death sum assured: S$250,000",amountText:"S$250,000",policyId:CUR}]}:{status:"uncertain",message:"I could not confirm one unambiguous printed fact in the available documents.",facts:[]});
  }
  if(p==="/api/chat/history"&&method==="GET"){if(!owner)unexpected.push(p);return json(route,{householdId:A,conversations:deleted?[]:[{id:HIST,title:"Previous chat",updated_at:"2026-12-27T10:00:00Z"}],nextCursor:null});}
  if(p==="/api/chat/history"&&method==="DELETE"){deletes.push(req.postDataJSON());deleted=true;return json(route,{deleted:true});}
  if(p==="/api/chat"||p.startsWith("/api/chat/jobs/")||p.startsWith("/api/chat/history/")||p.startsWith("/api/claims"))unexpected.push(p);
  return json(route,{});
 });
 return {posts,unexpected,deletes,allowMode:()=>{malformedMode=false;}};
}
for(const [label,width,height] of [["desktop",1280,800],["mobile",320,800]] as const){
 test("guided document fact presentation "+label,async({page})=>{
  await page.setViewportSize({width,height});
  const m=await mock(page);
  await page.goto("/chat?ask=old%20question&conversation=old");
  await expect(page.getByTestId("guided-ask")).toBeVisible();
  if(label==="mobile")await page.addStyleTag({content:"html{font-size:200%;}"});
  await expect(page.locator("textarea")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Check policy"})).toBeDisabled();
  await page.getByLabel("Whose policy?").selectOption(AV);
  await page.getByLabel("What would you like to check?").selectOption("life_limit");
  expect(m.posts).toEqual([]);
  await page.getByRole("button",{name:"Check policy"}).click();
  const result=page.getByTestId("guided-result");
  await expect(result).toContainText("S$250,000");await expect(result).toContainText("Fixture EquaLife · page 1");
  await expect(result).toContainText("Death sum assured: S$250,000");await expect(result.getByRole("link",{name:/Open Fixture EquaLife/})).toHaveAttribute("href","/policies#doc-"+CUR);
  expect(m.posts).toEqual([{household:A,memberId:AV,topic:"life_limit"}]);
  await page.getByLabel("Whose policy?").selectOption(ROW);await expect(result).toHaveCount(0);
  await page.getByRole("button",{name:"Check policy"}).click();await expect(result).toContainText("Couldn’t confirm from the documents");
  await expect(result).not.toContainText("250,000");
  expect(m.posts[1]).toEqual({household:A,memberId:ROW,topic:"life_limit"});
  expect(m.unexpected).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 });
}
test("guided mode malformed response never mounts legacy composer",async({page})=>{
 const m=await mock(page,false,true);await page.goto("/chat");
 await expect(page.locator(".page.chat-page").getByRole("alert")).toContainText("Ask couldn’t be opened");
 await expect(page.locator("textarea")).toHaveCount(0);
 m.allowMode();
 await page.getByRole("button",{name:"Try again"}).click();await expect(page.getByTestId("guided-ask")).toBeVisible();
 await expect(page.locator("textarea")).toHaveCount(0);
 expect(m.posts).toEqual([]);expect(m.unexpected).toEqual([]);
});
test("guided owner may delete metadata without opening old answers",async({page})=>{
 const m=await mock(page,true);await page.goto("/chat");await expect(page.getByTestId("guided-ask")).toBeVisible();
 await page.getByRole("button",{name:"Manage previous chats"}).click();
 await expect(page.getByText("Previous chat",{exact:true})).toBeVisible();
 await page.getByRole("button",{name:/Delete chat: Previous chat/}).click();
 expect(m.deletes).toEqual([]);
 await page.getByRole("button",{name:/Confirm delete chat: Previous chat/}).click();
 await expect(page.getByText("Previous chat",{exact:true})).toHaveCount(0);
 expect(m.deletes).toEqual([{conversationId:HIST,household:A}]);expect(m.unexpected).toEqual([]);
 await expect(page.getByRole("link",{name:"Household settings and export"})).toHaveAttribute("href","/household");
});
test("guided malformed fact cannot display as a checked answer",async({page})=>{
 const m=await mock(page,false,false,true);await page.goto("/chat");await expect(page.getByTestId("guided-ask")).toBeVisible();
 await page.getByLabel("Whose policy?").selectOption(AV);await page.getByLabel("What would you like to check?").selectOption("life_limit");await page.getByRole("button",{name:"Check policy"}).click();
 await expect(page.getByTestId("guided-ask").getByRole("alert")).toContainText("We couldn’t confirm an answer");await expect(page.getByTestId("guided-result")).toHaveCount(0);expect(m.posts.length).toBe(1);expect(m.unexpected).toEqual([]);
});
