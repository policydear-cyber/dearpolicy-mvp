/**
 * The pass that lets an account set a password without its current one (lib/auth/set-password-pass.ts) and the route
 * that honours it (app/api/auth/update-password). Pure checks plus source pins; the browser path is in
 * e2e/tests/v11-ux-login.spec.ts.
 *
 *   npm run auth:set-password-pass-test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { issueSetPasswordPass, leadsToSetPassword, setPasswordPassIsFor, SET_PASSWORD_PASS_TTL_MS } from "@/lib/auth/set-password-pass";

const ENV = { NODE_ENV: "test", UPLOAD_INTENT_SECRET: "made-up-secret-for-this-test" } as NodeJS.ProcessEnv;
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const NOW = 1_800_000_000_000;

test("a pass works for its own account until it expires, and for nobody else", () => {
  const pass = issueSetPasswordPass(A, NOW, ENV);
  assert.equal(setPasswordPassIsFor(pass, A, NOW, ENV), true);
  assert.equal(setPasswordPassIsFor(pass, A, NOW + SET_PASSWORD_PASS_TTL_MS - 1, ENV), true);
  assert.equal(setPasswordPassIsFor(pass, A, NOW + SET_PASSWORD_PASS_TTL_MS, ENV), false, "expired");
  assert.equal(setPasswordPassIsFor(pass, B, NOW, ENV), false, "another account");
  assert.equal(setPasswordPassIsFor(pass, "", NOW, ENV), false);
});

test("nothing forged, altered or malformed is accepted", () => {
  const pass = issueSetPasswordPass(A, NOW, ENV);
  const [id, expires, mac] = pass.split(".");
  const later = String(Number(expires) + 60_000);
  for (const [why, value] of [
    ["another account's id on the same signature", `${B}.${expires}.${mac}`],
    ["a later expiry on the same signature", `${id}.${later}.${mac}`],
    ["no signature", `${id}.${expires}.`],
    ["a wrong signature", `${id}.${expires}.${"A".repeat(mac.length)}`],
    ["a truncated signature", `${id}.${expires}.${mac.slice(0, -2)}`],
    ["an extra part", `${pass}.x`],
    ["only the id", id],
    ["empty", ""],
    ["an expiry far in the future, self-signed with another key", issueSetPasswordPass(A, NOW, { NODE_ENV: "test", UPLOAD_INTENT_SECRET: "another-secret" } as NodeJS.ProcessEnv)],
    ["a very long value", "a".repeat(5000)],
  ] as const) assert.equal(setPasswordPassIsFor(value, A, NOW, ENV), false, why);
  for (const value of [undefined, null, 1, {}, [pass]]) assert.equal(setPasswordPassIsFor(value, A, NOW, ENV), false);
  // A pass dated further ahead than one lifetime is refused even when correctly signed (a clock set forward).
  assert.equal(setPasswordPassIsFor(issueSetPasswordPass(A, NOW + 60 * 60 * 1000, ENV), A, NOW, ENV), false);
  assert.equal(SET_PASSWORD_PASS_TTL_MS, 60 * 60 * 1000, "an hour, no longer");
});

test("production never signs with a made-up key", () => {
  assert.throws(() => issueSetPasswordPass(A, NOW, { NODE_ENV: "production" } as NodeJS.ProcessEnv), /No server secret/);
  assert.equal(setPasswordPassIsFor("x.1.y", A, NOW, { NODE_ENV: "production" } as NodeJS.ProcessEnv), false);
});

test("only the set-password page itself counts as a destination", () => {
  for (const d of ["/update-password", "/update-password?first=1", "/update-password?first=1&next=%2Finvite%3Ftoken%3Dabc"]) assert.equal(leadsToSetPassword(d), true, d);
  for (const d of ["/", "/household", "/update-passwords", "/update-password/x", "/login?next=/update-password", "//evil.example/update-password", "/invite?token=update-password"]) assert.equal(leadsToSetPassword(d), false, d);
});

test("the route decides: no pass means the current password is required and checked, before anything changes", () => {
  const route = readFileSync("app/api/auth/update-password/route.ts", "utf8");
  assert.match(route, /const hasPass = setPasswordPassIsFor\(cookieStore\.get\(SET_PASSWORD_PASS_COOKIE\)\?\.value, user\.id\);/);
  assert.match(route, /if \(!hasPass\) \{\s*const current = typeof body\.currentPassword === "string" \? body\.currentPassword : "";\s*if \(!current\) \{\s*return NextResponse\.json\(\{ error: CURRENT_PASSWORD_REQUIRED_MESSAGE, reasonCode: "CURRENT_PASSWORD_REQUIRED" \}, \{ status: 400 \}\);/);
  assert.doesNotMatch(route, /body\.currentPassword !== undefined/, "never decided by whether the page sent the field");
  const order = ["setPasswordPassIsFor(", "currentPasswordAttempts.attempt(user.id)", "currentPasswordIsRight(user.email, current)", "supabase.auth.updateUser({ password })", "response.cookies.delete(SET_PASSWORD_PASS_COOKIE)"].map((x) => route.indexOf(x, route.indexOf("export async function POST")));
  assert.ok(order.every((n) => n > 0) && order.every((n, i) => i === 0 || n > order[i - 1]), order.join(","));
});

test("only the two emailed-link routes issue the pass, and only on their own redirect", () => {
  const callback = readFileSync("app/api/auth/callback/route.ts", "utf8");
  const confirm = readFileSync("app/api/auth/confirm/route.ts", "utf8");
  assert.match(callback, /return withSetPasswordPass\(NextResponse\.redirect\(new URL\(destination, url\.origin\)\), destination, data\.user\.id\);/);
  assert.match(confirm, /return withSetPasswordPass\(go\(destination\), destination, data\.user\.id\);/);
  const lib = readFileSync("lib/auth/set-password-pass.ts", "utf8");
  assert.match(lib, /if \(!leadsToSetPassword\(destination\)\) return response;/);
  assert.match(lib, /httpOnly: true,/);
});

test("the pass ends with its sign-in: sign-out and a password sign-in both remove it", async () => {
  const { withoutSetPasswordPass, SET_PASSWORD_PASS_COOKIE: name } = await import("../../lib/auth/set-password-pass");
  const { NextResponse } = await import("next/server");
  const cleared = withoutSetPasswordPass(NextResponse.json({ ok: true })).headers.get("set-cookie") ?? "";
  assert.match(cleared, new RegExp(`^${name}=;`));
  assert.match(cleared, /Expires=Thu, 01 Jan 1970/);
  const signout = readFileSync("app/api/auth/signout/route.ts", "utf8");
  assert.match(signout, /return withoutSetPasswordPass\(NextResponse\.json\(\{ ok: true \}\)\);/);
  const signin = readFileSync("app/api/auth/signin/route.ts", "utf8");
  // Every successful answer of the sign-in route goes through it (two JSON answers, two form redirects).
  assert.equal((signin.match(/return withoutSetPasswordPass\(/g) ?? []).length, 4);
  assert.doesNotMatch(signin, /return NextResponse\.json\(\{ ok: true/);
  assert.doesNotMatch(signin, /return formRedirect\("\/reviewer"\)|return formRedirect\(next \?\? "\/"\)/);
});
