/**
 * A time-limited pass that lets ONE account set a password without giving its current one, issued only when an emailed
 * link (password reset, or the first proof of an invited address) has just signed this browser in and sent it to the
 * set-password page (app/api/auth/callback, app/api/auth/confirm). Opening that link proves the person reads the
 * account's mailbox, which is what "Forgot your password?" rests on.
 *
 * Every other signed-in session must give the current password (app/api/auth/update-password): someone holding an
 * unlocked phone cannot lock the owner out (Test engineer, PR 1379: deciding this from what the page sends was not
 * enough, because the route could be called without the field).
 *
 * The pass is an httpOnly cookie: `<userId>.<expiresAtMs>.<mac>`. It is bound to the account, expires in an hour,
 * is signed with a server secret, and is removed once the password is set. It grants nothing else.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextResponse } from "next/server";

export const SET_PASSWORD_PASS_COOKIE = "dp_set_password";
// An hour: long enough for someone who opens the link, is interrupted, and comes back to the page (Critic, PR 1379).
export const SET_PASSWORD_PASS_TTL_MS = 60 * 60 * 1000;

let devKey: Buffer | null = null;
/** The same server secrets, in the same order, as the upload-intent token (app/api/policies/upload/intent-token.ts). */
function key(env: NodeJS.ProcessEnv): Buffer {
  const secret = env.UPLOAD_INTENT_SECRET || env.TELEMETRY_PSEUDONYM_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || env.CRON_SECRET;
  if (secret) return createHash("sha256").update(`dearpolicy-set-password-pass:${secret}`).digest();
  if (env.NODE_ENV === "production") throw new Error("No server secret is configured for the set-password pass.");
  devKey ??= randomBytes(32); // local development only: one random key per server process
  return devKey;
}

const mac = (userId: string, expiresAt: number, env: NodeJS.ProcessEnv) => createHmac("sha256", key(env)).update(`${userId}.${expiresAt}`).digest("base64url");

export function issueSetPasswordPass(userId: string, now = Date.now(), env: NodeJS.ProcessEnv = process.env): string {
  const expiresAt = now + SET_PASSWORD_PASS_TTL_MS;
  return `${userId}.${expiresAt}.${mac(userId, expiresAt, env)}`;
}

/** True only for an unexpired pass issued to this very account. Anything malformed, or any error, is a no. */
export function setPasswordPassIsFor(value: unknown, userId: string, now = Date.now(), env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    if (typeof value !== "string" || value.length > 300 || !userId) return false;
    const [id, expires, given, extra] = value.split(".");
    if (!id || !expires || !given || extra !== undefined) return false;
    if (id !== userId || !/^\d{10,16}$/.test(expires)) return false;
    const expiresAt = Number(expires);
    if (expiresAt <= now || expiresAt > now + SET_PASSWORD_PASS_TTL_MS) return false;
    const expected = Buffer.from(mac(id, expiresAt, env));
    const got = Buffer.from(given);
    return got.length === expected.length && timingSafeEqual(got, expected);
  } catch {
    return false;
  }
}

/** Whether an emailed link's destination is the set-password page (and nothing that merely contains its name). */
export function leadsToSetPassword(destination: string): boolean {
  return destination === "/update-password" || destination.startsWith("/update-password?");
}

/** Adds the pass to the redirect that sends a just-proven account to the set-password page; any other redirect is untouched. */
export function withSetPasswordPass<T extends NextResponse>(response: T, destination: string, userId: string): T {
  if (!leadsToSetPassword(destination)) return response;
  response.cookies.set(SET_PASSWORD_PASS_COOKIE, issueSetPasswordPass(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SET_PASSWORD_PASS_TTL_MS / 1000),
  });
  return response;
}

/** The pass ends with the sign-in it was issued in: signing out, or signing in with a password, removes one that was
 * never used (Test engineer, PR 1379: an unused pass outlived a sign-out and a normal sign-in for up to an hour). */
export function withoutSetPasswordPass<T extends NextResponse>(response: T): T {
  response.cookies.delete(SET_PASSWORD_PASS_COOKIE);
  return response;
}
