import { NextResponse, type NextRequest } from "next/server";
import { requireHouseholdContext, requireHouseholdOwnerContext, routeErrorResponse } from "@/lib/auth/request-context";
import { anotherHouseholdIsOpen } from "@/lib/household/shown-household";
import { layoutSharingOffered } from "@/lib/reading-quality/sharing";
import { chooseSharing, sharesLayouts } from "@/lib/reading-quality/store";
import { recordingStarted } from "@/lib/reading-quality/tables";

export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;

/** Whether Account settings offers the masked-layout choice, and what the household chose. */
export async function GET(request: NextRequest) {
  try {
    const { householdId } = await requireHouseholdContext(request);
    const started = await recordingStarted();
    const share = started && await sharesLayouts(householdId);
    // A household that said yes can always say no, even after the choice stops being offered.
    return NextResponse.json({ offered: (started && layoutSharingOffered()) || share, share });
  } catch (error) {
    return routeErrorResponse(error);
  }
}

/** Owner-only: yes or no to keeping masked layouts of the household's documents. No deletes what was kept. */
export async function PUT(request: NextRequest) {
  try {
    const { householdId } = await requireHouseholdOwnerContext(request);
    const elsewhere = anotherHouseholdIsOpen(householdId, request.nextUrl.searchParams.get("household"));
    if (elsewhere) return elsewhere;
    const body = await request.json().catch(() => ({}));
    if (typeof body.share !== "boolean") return NextResponse.json({ error: "Choose yes or no." }, { status: 400 });
    if (!(await recordingStarted()) || (body.share && !layoutSharingOffered())) return NextResponse.json({ error: "This choice isn’t available yet." }, { status: 503 });
    await chooseSharing(householdId, body.share);
    return NextResponse.json({ ok: true, share: body.share });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
