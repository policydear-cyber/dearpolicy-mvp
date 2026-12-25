/** A new visitor to /signup learns sign-up is invite-only BEFORE filling in the form, read from the server setting on each
 * request; open sign-up (the default) shows nothing new. Renders the real page; no database, no network.
 *   npm run -s auth:signup-invite-note-test */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$/i.test(k)) delete process.env[k];
let fetches = 0;
globalThis.fetch = (async () => { fetches++; throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { signupPageView } from "@/app/signup/signup-view";
import { INVITE_ONLY_NOTE } from "@/app/signup/SignupForm";
import { SIGNUP_CLOSED_MESSAGE, signupMode } from "@/lib/auth/signup-gate";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) {
  try { fn(); pass++; console.log("  ok  " + name); } catch (e) { fail++; console.log("  FAIL " + name + ": " + (e as Error).message); }
}
const render = (mode: string | undefined) => {
  if (mode === undefined) delete process.env.DEARPOLICY_SIGNUP_MODE; else process.env.DEARPOLICY_SIGNUP_MODE = mode;
  // The page reads the admin console's stored switch first (lib/auth/current-signup-mode.ts, covered by
  // scripts/admin/site-switches-test.ts); with nothing stored the Vercel setting decides, which is what this renders.
  return renderToStaticMarkup(signupPageView(signupMode(process.env)));
};
const note = 'data-testid="signup-invite-only"';
t("invite-only: the note is shown above the form", () => {
  const html = render("invite");
  assert.ok(html.includes(note) && html.includes(INVITE_ONLY_NOTE));
  assert.ok(html.indexOf(note) < html.indexOf("<form"), "note comes before the form");
});
t("any other value counts as invite-only too (fails closed, as the gate does)", () => { for (const v of ["INVITE", "closed", "yes"]) assert.ok(render(v).includes(note), v); });
t("open sign-up (unset, empty, \"open\") shows no note", () => { for (const v of [undefined, "", "open", " Open "]) assert.ok(!render(v).includes(note), String(v)); });
t("the note and the refusal tell the same story (invited email address)", () => {
  assert.match(INVITE_ONLY_NOTE, /invitation only/); assert.match(SIGNUP_CLOSED_MESSAGE, /invitation only/);
  assert.match(INVITE_ONLY_NOTE, /email address your invitation was sent to/);
});
t("the form is still there in both modes", () => { for (const v of ["invite", undefined]) assert.ok(render(v).includes('id="su-email"'), String(v)); });
// An invited person (arrived from an invitation link) joins someone else's household: the page says so and asks for an
// email and a password only. Anyone else still names their household and must choose its currency.
const INVITED = "/invite?token=" + "a".repeat(43);
const invited = (mode: string | undefined, next: string | null) => {
  if (mode === undefined) delete process.env.DEARPOLICY_SIGNUP_MODE; else process.env.DEARPOLICY_SIGNUP_MODE = mode;
  return renderToStaticMarkup(signupPageView(signupMode(process.env), next));
};
t("invited: told they are invited, and not asked for a household name or a currency", () => {
  for (const mode of [undefined, "invite"]) {
    const html = invited(mode, INVITED);
    assert.ok(html.includes("You\u2019re invited") && html.includes('data-testid="signup-invited-lead"'), String(mode));
    assert.ok(!html.includes('id="su-household"') && !html.includes('id="su-currency"'), String(mode));
    assert.ok(html.includes('id="su-email"') && html.includes('id="su-password"'), String(mode));
    assert.ok(!html.includes(note), "the lead already says which address to use");
    assert.ok(html.includes(`/login?next=${encodeURIComponent(INVITED)}`), "sign-in keeps the invitation");
  }
});
// Invite-only: the household is made when the emailed link is opened, so what was typed here was lost and asked again.
t("invite-only: the household name and currency are left for the page the emailed link opens, which asks for both", () => {
  const html = invited("invite", null);
  assert.ok(html.includes(note) && html.includes('id="su-email"') && html.includes('id="su-password"'));
  assert.ok(!html.includes('id="su-household"') && !html.includes('id="su-currency"'));
  assert.match(readFileSync("app/update-password/page.tsx", "utf8"), /<select id="up-currency" required/);
});
t("not invited: the household name and the compulsory currency are still asked", () => {
  for (const next of [null, "/invite", "/invite?token=short", "https://evil.example/invite?token=" + "a".repeat(43), "/household"]) {
    const html = invited(undefined, next);
    assert.ok(html.includes("Create your account") && !html.includes('data-testid="signup-invited-lead"'), String(next));
    assert.ok(html.includes('id="su-household"') && /<select id="su-currency"[^>]*required/.test(html), String(next));
  }
});
t("an address that already has an account is told so with the next step, not the auth service's own words", () => {
  const route = readFileSync("app/api/auth/signup/route.ts", "utf8");
  const said = /const ALREADY_REGISTERED_MESSAGE = "([^"]+)";/.exec(route)?.[1] ?? "";
  assert.match(said, /already has an account/); assert.match(said, /Sign in/); assert.match(said, /reset your password/);
  const rule = /const message = (\/[^\n]+\/i)\.test\(error\.message\) \? ALREADY_REGISTERED_MESSAGE : error\.message;/.exec(route)?.[1] ?? "";
  const re = new RegExp(rule.slice(1, rule.lastIndexOf("/")), "i");
  for (const m of ["User already registered", "user already exists", "A user with this email address has already been registered"]) assert.ok(re.test(m), m);
  for (const m of ["Password should be at least 8 characters", "Email rate limit exceeded", "Signups not allowed for this instance"]) assert.ok(!re.test(m), m);
});
t("a second sign-up within a minute says an email is already on its way, not the auth service's countdown", () => {
  const route = readFileSync("app/api/auth/signup/route.ts", "utf8");
  assert.match(/const JUST_EMAILED_MESSAGE = "([^"]+)";/.exec(route)?.[1] ?? "", /just sent an email.*Check your inbox/);
  const rule = /if \(\/([^\n]+)\/i\.test\(error\.message\)\) return NextResponse\.json\(\{ error: JUST_EMAILED_MESSAGE \}, \{ status: 429 \}\);/.exec(route)?.[1] ?? "";
  assert.ok(rule, "the rule is in the route");
  const re = new RegExp(rule, "i");
  assert.ok(re.test("For security purposes, you can only request this after 29 seconds."));
  // The service-wide limit is not "we just emailed you".
  for (const m of ["Email rate limit exceeded", "User already registered", "Signups not allowed for this instance"]) assert.ok(!re.test(m), m);
});
t("no network calls", () => assert.equal(fetches, 0));
console.log(`\nsignup invite note: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
