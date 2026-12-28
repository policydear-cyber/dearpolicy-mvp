import Link from "next/link";
import { parseEmailLinkType, parseTokenHash } from "@/lib/auth/email-link";
import "@/components/public/account-form.css";

/**
 * Where an emailed link lands (sign-up confirmation, sign-in link, password reset): one button. Only pressing it spends
 * the link's one-time token (app/api/auth/confirm), so a mail scanner or link preview that opens the link cannot use it
 * up, and it works in any browser, including the one inside a mail app (lib/auth/email-link.ts).
 */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const tokenHash = parseTokenHash(one(params.token_hash));
  const type = parseEmailLinkType(one(params.type));
  const next = one(params.next) ?? "";
  const reset = type === "recovery";

  const hasLink = tokenHash && type;

  return (
    <div className="account-layout signin-layout account-followup">
      <header className="account-intro">
        <h1 id="confirm-title">{!hasLink ? "Incomplete link" : reset ? "Reset your password" : "Confirm your email"}</h1>
      </header>
      <div className="account-panel">
        {hasLink ? (
          <form method="post" action="/api/auth/confirm" className="field account-form" aria-labelledby="confirm-title">
            <input type="hidden" name="token_hash" value={tokenHash} />
            <input type="hidden" name="type" value={type} />
            <input type="hidden" name="next" value={next} />
            <button className="button primary account-submit" type="submit">
              {reset ? "Choose a new password" : "Confirm and sign in"}
            </button>
          </form>
        ) : (
          <>
            <p className="account-instruction">Reopen the email link, or sign in to request a new one.</p>
            <p className="auth-links">
              <Link href="/login">Go to sign in</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
