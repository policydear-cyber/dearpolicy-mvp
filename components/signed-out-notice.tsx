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
      } else if (response.ok && live && watched(args[0])) {
        // The server answered a request of this page as signed in (the person signed in again in another tab): the
        // notice is no longer true, so it goes (Test engineer, PR 1390).
        setSignedOut(false);
      }
      return response;
    };
    return () => { live = false; window.fetch = original; };
  }, []);
  if (!signedOut) return null;
  // Back to exactly where they were: the page and what it was showing (a person, a document), not the plain page.
  const back = `${path}${typeof window === "undefined" ? "" : window.location.search}`;
  return (
    <div className="alert error signed-out-notice" role="alert" data-testid="signed-out-notice">
      <span><strong>You&rsquo;ve been signed out.</strong> {SIGNED_OUT_MESSAGE.replace(/^You[’']ve been signed out\.\s*/, "")}</span>
      <a className="button secondary" href={`/login?next=${encodeURIComponent(back)}`}>Sign in again</a>
    </div>
  );
}

/** Only this site's own API, and never the routes that answer without a sign-in: the sign-in routes (a wrong password
 *  there is not a session that ended) and the health check (its good answer says nothing about who is signed in). */
function watched(input: Parameters<typeof fetch>[0]): boolean {
  try {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, window.location.origin);
    return url.origin === window.location.origin && url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/auth/") && url.pathname !== "/api/login" && url.pathname !== "/api/health";
  } catch { return false; }
}
