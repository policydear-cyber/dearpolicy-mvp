/** Scripted test: the sign-up form says what happens after "Create account" (Live tester, 26 Nov: a newcomer could not tell whether an
 * email check or the upload comes next). Source checks on app/signup/SignupForm.tsx. No model, network or database.
 *   npm run -s format:signup-next-step-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const form = readFileSync("app/signup/SignupForm.tsx", "utf8");

test("N1 ready sign-up explains conditional email confirmation and what comes after it", () => {
  assert.match(form, /readyForNextStep && <p[^>]+data-testid="signup-next-step">Confirm your email if asked, then add your family and first policy\./);
});
test("N2 missing currency gets its own hint, and the next-step hint waits for it", () => {
  assert.match(form, /const currencyHint = credentialsReady && needsCurrency;/);
  assert.match(form, /currencyHint && <p[^>]+>Choose your policy currency to continue\./);
  assert.match(form, /readyForNextStep = credentialsReady && !needsCurrency && !inviteNext;/);
});
test("N3 email feedback appears next to the field after it has been touched", () => {
  assert.match(form, /const emailHint = emailTouched && !emailOk/);
  assert.match(form, /id="su-email-hint"[^>]*aria-live="polite">\{emailHint\}/);
});
test("N4 the check-your-email notice says what follows the link for both sign-up paths", () => {
  assert.match(form, /setNotice\(inviteNext\s*\? "Open the email link to join the household\.[^"]+"\s*:\s*"Open the email link to finish signing up\. Then add your family and first policy\./);
});
test("N5 a next step waits for valid credentials and disappears while submitting, after a notice or after an error", () => {
  assert.match(form, /const credentialsReady = emailOk && password\.length >= 8 && !busy && !notice && !error;/);
  assert.match(form, /disabled=\{busy \|\| !email\.trim\(\) \|\| password\.length < 8 \|\| needsCurrency\}/);
});
test("N6 the submit button describes both hints when present and the confirmation is announced", () => {
  assert.match(form, /aria-describedby=\{currencyHint \|\| readyForNextStep \? "su-ready-hint" : undefined\}/);
  assert.match(form, /<div className="alert" role="status">\{notice\}/);
});

console.log(`signup next step: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
