"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/admin/access";
import { settleReport, startReadingRecords, type ReadingChange } from "@/lib/admin/reading-problems";

export type ReadingState = { result: ReadingChange | null };

/** A server action is a public POST endpoint, so each one checks the allow-list again. */
export async function startRecordingAction(): Promise<ReadingState> {
  const user = await getCurrentUser().catch(() => null);
  if (!isAdminUser(user)) return { result: { ok: false, reason: "Not allowed." } };
  const result = await startReadingRecords({ id: user!.id, email: user!.email! });
  if (result.ok) for (const page of ["/admin/reading", "/admin/feedback", "/admin/inputs"]) revalidatePath(page);
  return { result };
}

export async function settleReportAction(_previous: ReadingState, form: FormData): Promise<ReadingState> {
  const user = await getCurrentUser().catch(() => null);
  if (!isAdminUser(user)) return { result: { ok: false, reason: "Not allowed." } };
  const result = await settleReport(form.get("id"), form.get("status"), { id: user!.id, email: user!.email! });
  if (result.ok) revalidatePath("/admin/reading");
  return { result };
}
