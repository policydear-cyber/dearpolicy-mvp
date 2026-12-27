import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireHouseholdContext,routeErrorResponse } from "@/lib/auth/request-context";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { anotherHouseholdIsOpen } from "@/lib/household/shown-household";
import { guidedChatHeld,guidedFactsEnabled } from "@/lib/chat/guided-mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const ROUTE_AUTH = "household-member" as const;
const NO_STORE = { "Cache-Control":"no-store" };
const Body = z.object({
  household:z.string().uuid(),
  memberId:z.string().uuid(),
  topic:z.enum(["life_limit","critical_illness_limit","accident_limit","cancellation_terms"]),
}).strict();

export async function GET(request:NextRequest) {
  try {
    const ctx=await requireHouseholdContext(request);
    if (!guidedChatHeld()) return NextResponse.json({enabled:false},{headers:NO_STORE});
    if (!guidedFactsEnabled()) return NextResponse.json({error:"Guided document facts are not available."},{status:503,headers:NO_STORE});
    const { GUIDED_TOPICS }=await import("@/lib/chat/guided-facts");
    const r=await query<{id:string;name:string}>(`SELECT f.id::text AS id,f.display_name AS name FROM family_members f
      JOIN accounts a ON a.id=f.account_id WHERE f.account_id=$1 AND ${activePredicate("f")} AND ${activePredicate("a")} ORDER BY f.created_at,f.id`,[ctx.householdId]);
    return NextResponse.json({enabled:true,householdId:ctx.householdId,owner:ctx.role==="owner",people:r.rows,
      topics:Object.entries(GUIDED_TOPICS).map(([id,topic])=>({id,label:topic.label}))},{headers:NO_STORE});
  } catch(error) { const response=routeErrorResponse(error); response.headers.set("Cache-Control","no-store"); return response; }
}
export async function POST(request:NextRequest) {
  try {
    const ctx=await requireHouseholdContext(request);
    if(!guidedFactsEnabled()) return NextResponse.json({error:"Guided document facts are not available."},{status:403,headers:NO_STORE});
    const body=Body.parse(await request.json().catch(()=>({})));
    if(anotherHouseholdIsOpen(ctx.householdId,body.household))
      return NextResponse.json({error:"This page shows a different household. Refresh it before looking up a fact."},{status:409,headers:NO_STORE});
    const { guidedPerson,lookupGuidedFact }=await import("@/lib/chat/guided-facts");
    const person=await guidedPerson(ctx.householdId,body.memberId);
    if(!person) return NextResponse.json({error:"Family member not found."},{status:404,headers:NO_STORE});
    return NextResponse.json(await lookupGuidedFact(ctx.householdId,person,body.topic),{headers:NO_STORE});
  }catch(error) {
    if(error instanceof z.ZodError)return NextResponse.json({error:"Choose a family member and a listed document fact."},{status:400,headers:NO_STORE});
    const response=routeErrorResponse(error);
    if(response.status===500)return NextResponse.json({status:"unavailable",message:"Document facts could not be checked just now.",facts:[]},{status:503,headers:NO_STORE});
    response.headers.set("Cache-Control","no-store"); return response;
  }
}
