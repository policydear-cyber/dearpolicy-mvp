"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/admin/access";
import { markFeedback, type FeedbackChange } from "@/lib/admin/feedback";
import { startReadingRecords } from "@/lib/admin/reading-problems";

export type FeedbackState = { result: FeedbackChange | null };

/** A server action is a public POST endpoint, so each one checks the allow-list again. */
export async function openFeedbackAction(): Promise<FeedbackState> {
  const user = await getCurrentUser().catch(() => null);
  if (!isAdminUser(user)) return { result: { ok: false, reason: "Not allowed." } };
  const result = await startReadingRecords({ id: user!.id, email: user!.email! });
  if (result.ok) revalidatePath("/admin/feedback");
  return { result };
}

export async function markFeedbackAction(_previous: FeedbackState, form: FormData): Promise<FeedbackState> {
  const user = await getCurrentUser().catch(() => null);
  if (!isAdminUser(user)) return { result: { ok: false, reason: "Not allowed." } };
  const result = await markFeedback(form.get("id"), form.get("status"), { id: user!.id, email: user!.email! });
  if (result.ok) revalidatePath("/admin/feedback");
  return { result };
}
