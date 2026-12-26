import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { FEEDBACK_KIND_CODES, FEEDBACK_MAX } from "@/lib/feedback/kinds";
import { saveFeedback } from "@/lib/feedback/store";
import { feedbackOpen } from "@/lib/reading-quality/tables";

export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;

const Body = z.object({ kind: z.enum(FEEDBACK_KIND_CODES), message: z.string().trim().min(1).max(FEEDBACK_MAX) });

/** Whether feedback can be kept yet; until an admin opens it, no page offers it. */
export async function GET(request: NextRequest) {
  try {
    await requireHouseholdContext(request);
    return NextResponse.json({ open: await feedbackOpen() });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

/** "Share feedback", from any member of the household. It changes nothing in the household and its words are never logged. */
export async function POST(request: NextRequest) {
  try {
    const { householdId } = await requireHouseholdContext(request);
    const body = Body.parse(await request.json().catch(() => ({})));
    if (!(await feedbackOpen())) return NextResponse.json({ error: "Feedback isn’t open yet. Please try again later." }, { status: 503 });
    const saved = await saveFeedback(householdId, body.kind, body.message);
    if (saved === "too_many") return NextResponse.json({ error: "That’s the most we can take in one day. Please send the rest tomorrow." }, { status: 429 });
    if (saved === "not_found") return NextResponse.json({ error: "Your feedback didn’t send. Please try again." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Your feedback didn’t send. Please check what you wrote and try again." }, { status: 400 });
    const authResponse = routeErrorResponse(error);
    return authResponse.status === 500 ? NextResponse.json({ error: "Your feedback didn’t send. Please try again." }, { status: 500 }) : authResponse;
  }
}
