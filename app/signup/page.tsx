import { currentSignupMode } from "@/lib/auth/current-signup-mode";
import { signupPageView } from "./signup-view";
import { safeInviteNext } from "@/lib/auth/invite-return";
import "@/components/public/account-form.css";

/** Read on every request: whether sign-up is invite-only is a server setting (the admin console's switch, else
 * DEARPOLICY_SIGNUP_MODE), never baked into the build. The form itself is a client component (./SignupForm.tsx). */
export const dynamic = "force-dynamic";

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { mode } = await currentSignupMode();
  // Arrived from an invitation link: only that exact shape counts (lib/auth/invite-return.ts).
  const next = (await searchParams).next;
  return signupPageView(mode, safeInviteNext(typeof next === "string" ? next : null));
}
