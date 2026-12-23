"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/admin/access";
import { addInvites, removeInvite, type InviteChange } from "@/lib/admin/invites";

export type InviteState = { result: InviteChange | null };

/**
 * Adds or removes invited addresses from the admin console. A server action is a public POST endpoint, so the
 * allow-list is checked again here; only the typed addresses come from the browser.
 */
async function admin() {
  const user = await getCurrentUser().catch(() => null);
  return isAdminUser(user) ? { id: user!.id, email: user!.email! } : null;
}

export async function addInvitesAction(_previous: InviteState, form: FormData): Promise<InviteState> {
  const who = await admin();
  if (!who) return { result: { ok: false, reason: "Not allowed." } };
  const result = await addInvites(String(form.get("entries") ?? ""), who);
  if (result.ok) revalidatePath("/admin/invites");
  return { result };
}

export async function removeInviteAction(_previous: InviteState, form: FormData): Promise<InviteState> {
  const who = await admin();
  if (!who) return { result: { ok: false, reason: "Not allowed." } };
  const result = await removeInvite(String(form.get("entry") ?? ""), who);
  if (result.ok) revalidatePath("/admin/invites");
  return { result };
}
