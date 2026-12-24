import Link from "next/link";
import { PRIVACY_NOTICE_FINAL } from "@/lib/privacy/notice-status";
import type { SignupMode } from "@/lib/auth/signup-gate";
import SignupForm from "./SignupForm";

/** The sign-up page for a given mode (app/signup/page.tsx; scripts/auth/signup-invite-note-test.ts renders it without a database). */
export function signupPageView(mode: SignupMode, invitedNext: string | null = null) {
  return (
    <SignupForm
      inviteOnly={mode === "invite"}
      invitedNext={invitedNext}
      footer={PRIVACY_NOTICE_FINAL ? (
        <p className="field-hint">
          By creating an account you agree to our <Link href="/terms">terms of use</Link> and to how we handle your information, as set out in our <Link href="/privacy">privacy notice</Link>.
        </p>
      ) : null}
    />
  );
}
