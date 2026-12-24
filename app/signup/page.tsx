import { currentSignupMode } from "@/lib/auth/current-signup-mode";
import { signupPageView } from "./signup-view";

/** Read on every request: whether sign-up is invite-only is a server setting (the admin console's switch, else
 * DEARPOLICY_SIGNUP_MODE), never baked into the build. The form itself is a client component (./SignupForm.tsx). */
export const dynamic = "force-dynamic";

export default async function SignupPage() {
  const { mode } = await currentSignupMode();
  return signupPageView(mode);
}
