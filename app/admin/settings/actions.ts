"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/admin/access";
import { setSignupMode, type SwitchChange } from "@/lib/admin/site-switches";

export type SwitchState = { result: SwitchChange | null };

/**
 * Switches sign-up between open and invite only from the admin console. A server action is a public POST endpoint, so
 * the allow-list is checked again here; only the chosen mode comes from the browser.
 */
export async function setSignupModeAction(_previous: SwitchState, form: FormData): Promise<SwitchState> {
  const user = await getCurrentUser().catch(() => null);
  if (!isAdminUser(user)) return { result: { ok: false, reason: "Not allowed." } };
  const result = await setSignupMode(form.get("mode"), { id: user!.id, email: user!.email! });
  if (result.ok) { revalidatePath("/admin/settings"); revalidatePath("/admin"); revalidatePath("/admin/invites"); }
  return { result };
}
