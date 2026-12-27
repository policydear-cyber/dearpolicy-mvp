import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { REPORT_KIND_CODES, REPORT_UNAVAILABLE_CODE, REPORT_UNAVAILABLE_MESSAGE } from "@/lib/reading-quality/problems";
import { fixedReports, saveProblemReport } from "@/lib/reading-quality/store";
import { recordingStarted } from "@/lib/reading-quality/tables";

export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;

const Body = z.object({
  documentId: z.string().uuid().optional(), personId: z.string().uuid().optional(),
  kind: z.enum(REPORT_KIND_CODES), message: z.string().trim().max(1000).default(""),
}).refine((b) => !!b.documentId !== !!b.personId, "one of documentId and personId")
  .refine((b) => b.kind !== "something_else" || b.message.length > 0, "something else needs a note");

/** A report is a private note, never a substitute for the household's evidence. No storage means no report. */
function reportUnavailable() {
  return NextResponse.json({ error: REPORT_UNAVAILABLE_MESSAGE, code: REPORT_UNAVAILABLE_CODE }, { status: 503 });
}

/** "Something wrong? Tell us" on Coverage or Documents: any household member may send a note.
 * It changes no answer and is retained only in the scoped admin report store for up to 90 days,
 * or until its document/household is deleted. Never log a note or its resource identifiers. */
export async function POST(request: NextRequest) {
  try {
    const { householdId } = await requireHouseholdContext(request);
    const body = Body.parse(await request.json().catch(() => ({})));
    const about = body.documentId ? { documentId: body.documentId } : { personId: body.personId! };
    try {
      if (!(await recordingStarted())) return reportUnavailable();
      const saved = await saveProblemReport(householdId, about, body.kind, body.message);
      if (saved === "not_found") return NextResponse.json({ error: "Could not send that" }, { status: 404 });
      if (saved === "too_many") return NextResponse.json({ error: "Too many reports today" }, { status: 429 });
      return NextResponse.json({ ok: true });
    } catch {
      // A store/availability exception may quote a note or identifier. Never forward it to a log or error reporter.
      return reportUnavailable();
    }
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "Could not send that" }, { status: 400 });
    const authResponse = routeErrorResponse(error);
    return authResponse.status === 500 ? NextResponse.json({ error: "Could not send that" }, { status: 500 }) : authResponse;
  }
}

/** Which documents and people had a reported problem fixed lately, by id only; and whether reports can be kept now. */
export async function GET(request: NextRequest) {
  try {
    const { householdId } = await requireHouseholdContext(request);
    const kept = await recordingStarted();
    return NextResponse.json({ kept, fixed: kept ? await fixedReports(householdId) : { documents: [], people: [] } });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
