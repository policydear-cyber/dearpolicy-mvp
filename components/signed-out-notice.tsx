"use client";

import { useEffect, useState } from "react";
import { SIGNED_OUT_MESSAGE, isSignedOutAnswer } from "@/components/customer-text";

/**
 * A sign-in can end while a page is open (it ran out, or the person signed out in another tab). Opening a page then
 * goes to the sign-in screen, but a button on a page that is already open only got the server's "Not authenticated"
 * back, shown as-is beside the button, with no way forward (first-use walk, 24 Dec).
 *
 * This watches the page's own requests. When the server says the person is not signed in, it says so in plain words
 * at the top of the screen, with the way back in; after signing in the person returns to the page they were on. It
 * does not act on "sign in again to confirm it's you" (the person IS signed in there) or on the sign-in routes.
 */
export function SignedOutNotice({ path }: { path: string }) {
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    const original = window.fetch;
    let live = true;
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const response = await original(...args);
      if (response.status === 401 && watched(args[0])) {
        void response.clone().json().then((body) => { if (live && isSignedOutAnswer(body?.error)) setSignedOut(true); }).catch(() => {});
      }
      return response;
    };
    return () => { live = false; window.fetch = original; };
  }, []);
  if (!signedOut) return null;
  return (
    <div className="alert error signed-out-notice" role="alert" data-testid="signed-out-notice">
      <span><strong>You&rsquo;ve been signed out.</strong> {SIGNED_OUT_MESSAGE.replace(/^You[’']ve been signed out\.\s*/, "")}</span>
      <a className="button secondary" href={`/login?next=${encodeURIComponent(path)}`}>Sign in again</a>
    </div>
  );
}

/** Only this site's own API, and never the sign-in routes (a wrong password there is not a session that ended). */
function watched(input: Parameters<typeof fetch>[0]): boolean {
  try {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, window.location.origin);
    return url.origin === window.location.origin && url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/auth/") && url.pathname !== "/api/login";
  } catch { return false; }
}
