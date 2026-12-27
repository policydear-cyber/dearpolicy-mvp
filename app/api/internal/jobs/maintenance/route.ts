import { NextResponse, type NextRequest } from "next/server";
import { authorizeJobRunner } from "@/lib/jobs/cron-runner";
import { scrubDeletedDocuments } from "@/lib/lifecycle/content-scrub";
import { bringInComingEverywhere, settleEndedEverywhere } from "@/lib/policies/coming-schedules";
import { settleStoredSchedule } from "@/lib/rag/ingest";
import { purgeSoon } from "@/lib/storage/purge";
import { forgetOldFeedback } from "@/lib/feedback/store";
import { forgetOldInputRecords } from "@/lib/inputs/record";
import { forgetOldReadingRecords } from "@/lib/reading-quality/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const ROUTE_AUTH = "internal" as const;
const NO_STORE = { "Cache-Control": "no-store" };

/** Keep global housekeeping on its daily schedule, independent of five-minute job polling. */
export async function GET(request: NextRequest) {
  const auth = authorizeJobRunner(request.headers.get("authorization"));
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.status === 503 ? "Job runner is not configured." : "Unauthorized." },
      { status: auth.status, headers: NO_STORE },
    );
  }
  try {
    // The daily pass also finishes any document deletion whose cleanup failed
    // earlier: content scrubbed, files removed (both bounded, never throw).
    await scrubDeletedDocuments();
    await purgeSoon();
    // A renewed schedule uploaded before it started takes over on its day (lib/policies/coming-schedules.ts; never throws).
    await bringInComingEverywhere(settleStoredSchedule);
    // One kept beside its renewal for somebody the renewal leaves out gives way once it has ended.
    await settleEndedEverywhere(settleStoredSchedule);
    // Reports and masked layouts kept long enough are deleted (never throws).
    await forgetOldReadingRecords();
    await forgetOldFeedback();
    await forgetOldInputRecords();
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    // Never return a payload, error message or resource identifier.
    console.error(`daily maintenance: failed (${error instanceof Error ? error.name : "unknown"})`);
    return NextResponse.json({ ok: false, error: "Daily maintenance failed." }, { status: 500, headers: NO_STORE });
  }
}
