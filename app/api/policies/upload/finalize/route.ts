import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireHouseholdOwnerContext, routeErrorResponse } from "@/lib/auth/request-context";
import { scheduleRequestDrain } from "@/lib/jobs/request-drain";
import { readPolicyFile } from "@/lib/storage";
import { acceptPolicyUpload, MAX_DOCUMENT_BYTES, TOO_LARGE_MESSAGE, uploadErrorResponse } from "../accept";
import { UPLOAD_COPY } from "@/lib/documents/upload-problems";
import { verifyUploadIntent } from "../intent-token";
import { recorded } from "@/lib/inputs/record";
import { anotherHouseholdIsOpen } from "@/lib/household/shown-household";

export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;
export const maxDuration = 300;

const Schema = z.object({ token: z.string().min(1).max(8192), pdfPassword: z.string().max(500).optional() });

/**
 * Step 3 of a direct upload: the browser has sent the file to storage; the
 * server now reads the STORED bytes and runs every check the classic upload
 * runs (./accept.ts) -- size, file-signature sniffing, extension/MIME
 * agreement, image decodability, household-scoped family member, duplicate
 * detection -- then records the document and queues it for the malware scan
 * and processing. Nothing the browser says about the file is trusted; a
 * refused file's object is deleted.
 */
export const POST = recorded("document", "upload", async (request: NextRequest) => {
  try {
    const body = Schema.parse(await request.json().catch(() => ({})));
    const ctx = await requireHouseholdOwnerContext(request);
    scheduleRequestDrain();
    const intent = verifyUploadIntent(body.token);
    // Another household was opened while the file was on its way: nothing is filed in either. The file
    // is left to the storage cleanup (lib/storage/cleanup.ts): deleting it here could take it from under the same upload
    // being accepted at that moment by a repeated request (Test engineer, PR 1556).
    const elsewhere = intent?.userId === ctx.userId ? anotherHouseholdIsOpen(ctx.householdId, intent.householdId) : null;
    if (elsewhere) return elsewhere;
    if (!intent || intent.householdId !== ctx.householdId || intent.userId !== ctx.userId) {
      return NextResponse.json({ error: "This upload has expired. Choose the file again." }, { status: 403 });
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await readPolicyFile(intent.storageKey));
    } catch {
      return NextResponse.json({ error: UPLOAD_COPY.interrupted, reasonCode: "UPLOAD_INCOMPLETE" }, { status: 409 });
    }
    if (bytes.length > MAX_DOCUMENT_BYTES) {
      return NextResponse.json({ error: TOO_LARGE_MESSAGE, reasonCode: "FILE_TOO_LARGE" }, { status: 400 });
    }
    if (bytes.length !== intent.byteSize) {
      return NextResponse.json({ error: UPLOAD_COPY.interrupted, reasonCode: "UPLOAD_INCOMPLETE" }, { status: 409 });
    }
    return await acceptPolicyUpload({
      request, ctx, policyId: intent.policyId, bytes, filename: intent.filename, mimeType: intent.mimeType,
      familyMemberId: intent.familyMemberId, explicitFamilyMember: intent.explicitFamilyMember,
      pdfPassword: body.pdfPassword ?? "", supersedesPolicyId: intent.supersedesPolicyId, storedKey: intent.storageKey,
    });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: "This upload has expired. Choose the file again." }, { status: 400 });
    const known = uploadErrorResponse(error, request);
    if (known) return known;
    const authResponse = routeErrorResponse(error, { request, route: "/api/policies/upload/finalize" });
    if (authResponse.status === 500) return NextResponse.json({ error: UPLOAD_COPY.finishFailed }, { status: 500 });
    return authResponse;
  }
}, { savedElsewhere: true });
