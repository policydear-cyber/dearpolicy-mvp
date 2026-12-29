/** Public landing is outcome-led; currency rules stay in the contextual sign-up and household controls. Source checks.
 * npm run -s format:landing-copy-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const landing = readFileSync("app/welcome/page.tsx", "utf8");
const signup = readFileSync("app/signup/SignupForm.tsx", "utf8");
const household = readFileSync("app/household/page.tsx", "utf8");
const prompt = readFileSync("components/household-currency-prompt.tsx", "utf8");

test("L1 landing omits technical standalone currency guidance and its obsolete fine-print container", () => {
  assert.doesNotMatch(landing, /We keep the currency shown|currency you choose at sign-up|landing-fineprint|FINE_PRINT/);
});
test("L2 contextual sign-up, prompted choice and household settings retain the real currency rule", () => {
  assert.match(signup, /<select id="su-currency"[^>]*required[^\n]*aria-describedby="su-currency-hint"/);
  assert.match(signup, /Used for amounts without a currency\. Change it later in Account settings\./);
  assert.match(prompt, /DearPolicy uses it only for amounts a document prints without a currency\. A currency the document prints always comes first\./);
  assert.match(household, /Amounts printed with only “\$” or no currency are read in this currency\. A currency printed in the document, such as S\$ or US\$, comes first\./);
  assert.match(household, /Until you choose, DearPolicy doesn\\u2019t assume one\./);
});
test("L3 no jargon: the word 'bare' and the claim 'never guessed' are gone from the landing page", () => { assert.doesNotMatch(landing, /\bbare\b/i); assert.doesNotMatch(landing, /never guessed/i); });

const reset = readFileSync("app/reset-password/page.tsx", "utf8");
const intro = /id="reset-instruction">(Enter your email[^<]*)<\/p>\s*<form/.exec(reset)?.[1] ?? "";
test("L4 the reset page tells a worried person what happens next, before the button, without saying whether the email has an account", () => {
  assert.match(intro, /^Enter your email\./);
  assert.match(reset, /If your email matches an account, we sent a reset link\./);
  assert.doesNotMatch(intro, /\b(no account|not registered|does not exist)\b/i);
});
test("L5 it asks for the same browser, matching the 'opened in a different browser' error the page can show", () => {
  assert.match(intro, /Open the reset link in this browser\.$/);
  assert.match(reset, /opened in a different browser/);
});

test("L6 a refused or failed request keeps the form and says no link was sent; only a successful response shows the 'sent' line", () => {
  assert.match(reset, /if \(res\.ok\) setSent\(true\);/);
  assert.match(reset, /res\.status === 429 \? SEND_PROBLEMS\.tooMany : SEND_PROBLEMS\.failed/);
  assert.match(reset, /\} catch \{\s*setProblem\(SEND_PROBLEMS\.failed\);/);
  assert.doesNotMatch(reset, /finally \{[^}]*setSent\(true\)/);
  assert.match(reset, /const message = problem \?\? linkError;/);
  assert.match(reset, /message && <div className="alert error" role="alert">\{message\}/);
  assert.match(reset, /setProblem\(null\);/);
  assert.match(reset, /We couldn’t send the link\. Try again in a moment\./);
  assert.match(reset, /from this connection/);
});
test("L7 the failure lines never say whether an email has an account", () => {
  const block = /const SEND_PROBLEMS = \{[^}]*\};/.exec(reset)?.[0] ?? "";
  assert.ok(block.length > 0);
  assert.match(block, /tooMany: "[^"]*"/);
  assert.match(block, /failed: "[^"]*"/);
  assert.doesNotMatch(block, /\b\d+\b|\.tsx?\b|status|error code/i, "no numbers, file names or status codes in text people read");
  assert.doesNotMatch(block, /\b(could not find|not found|instantly|within \w+ minutes)\b/i);
  assert.doesNotMatch(block, /\b(no account|not registered|does not exist|unknown email)\b/i);
});

console.log(`landing copy: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
