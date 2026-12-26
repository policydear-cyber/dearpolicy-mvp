import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { REPORT_KIND_CODES } from "@/lib/reading-quality/problems";
import { fixedReports, saveProblemReport } from "@/lib/reading-quality/store";
import { recordingStarted } from "@/lib/reading-quality/tables";

export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;

const Body = z.object({
  documentId: z.string().uuid().optional(), personId: z.string().uuid().optional(),
  kind: z.enum(REPORT_KIND_CODES), message: z.string().trim().max(1000).default(""),
}).refine((b) => !!b.documentId !== !!b.personId, "one of documentId and personId")
  .refine((b) => b.kind !== "something_else" || b.message.length > 0, "something else needs a note");

/** "Something wrong? Tell us" on Coverage (one person's cover) and Documents (one document): any member of the household
 * may send it. It changes nothing on the page or in any answer. It is kept for the admin console (/admin/reading) and
 * deleted after 90 days, or with its document or household. The note is a person's own words, so it is never logged once
 * it can be kept; until recording has been started it goes to the server log, as it always did, and nowhere else. */
export async function POST(request: NextRequest) {
  try {
    const { householdId } = await requireHouseholdContext(request);
    const body = Body.parse(await request.json().catch(() => ({})));
    const about = body.documentId ? { documentId: body.documentId } : { personId: body.personId! };
    if (!(await recordingStarted())) {
      console.warn(JSON.stringify({ event: "reading.report", personalData: true, accountId: householdId, ...about, kind: body.kind, message: body.message, at: new Date().toISOString() }));
      return NextResponse.json({ ok: true });
    }
    const saved = await saveProblemReport(householdId, about, body.kind, body.message);
    if (saved === "not_found") return NextResponse.json({ error: "Could not send that" }, { status: 404 });
    if (saved === "too_many") return NextResponse.json({ error: "Too many reports today" }, { status: 429 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Could not send that" }, { status: 400 });
    const authResponse = routeErrorResponse(error);
    return authResponse.status === 500 ? NextResponse.json({ error: "Could not send that" }, { status: 500 }) : authResponse;
  }
}

/** Which documents and people had a reported problem fixed lately, by id only; and whether a note sent now is kept (and so
 * deleted) as the form says, or only reaches the server log. */
export async function GET(request: NextRequest) {
  try {
    const { householdId } = await requireHouseholdContext(request);
    const kept = await recordingStarted();
    return NextResponse.json({ kept, fixed: kept ? await fixedReports(householdId) : { documents: [], people: [] } });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
