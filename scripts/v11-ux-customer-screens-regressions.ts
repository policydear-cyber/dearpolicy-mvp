/**
 * V1.1 Task 4 (customer experience) -- static and unit regressions.
 *
 *   node --import tsx scripts/v11-ux-customer-screens-regressions.ts
 *
 * 1. Every household screen (app/**\/page.tsx outside app/operator and
 *    app/reviewer, plus the app shell) is scanned for system work shown to
 *    customers: database/search/queue/scanner/model status, model or
 *    provider names, quotas, billing, token counts, internal rule/contract/
 *    page counts, ruled-out lists, and the routine repair tasks ("re-read all
 *    documents", "re-analyse", "confirm this heading", "fix a row").
 * 2. The operator area exists, is gated by the staff authorization boundary
 *    and holds the diagnostics and extraction review that left household
 *    screens.
 * 3. Claims list and claim detail render status and requested documents only
 *    from claimDisplayStatus() (the API's `display`), never from raw status.
 * 4. Usage & Cost is out of household navigation; the plan page has no
 *    infrastructure detail; the operator page states the owner's provider
 *    budget honestly.
 * 5. Sign-in reads the form at submit, is never disabled by empty state, and
 *    navigates once.
 * 6. customerMessage()/customerAnswerText() hide raw provider errors (the
 *    endowment defect fixture: a raw OpenAI quota error with an organisation
 *    identifier) and keep plain messages.
 */
import { repeatedCards, cardSignature } from "@/lib/benefit-table/repeat-card";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { checkDocumentLimit, checkQuestionLimit, limitForMember } from "@/lib/plans/catalogue";
import { sameName } from "@/lib/policies/document-name";
import { readInPartAdvice } from "@/lib/documents/failure-advice";
import { uncheckedPagesNote } from "@/lib/documents/layout-check";
import { firstYearNote, premiumFigure } from "@/lib/benefit-table/first-year-note";
import { leftTheFold, splitAfter, splitHeld } from "@/lib/policies/held-rows";
import { isoDateWords } from "@/lib/format/detail-date";
import { waitingNote } from "@/lib/benefit-table/waiting-note";
import { printedDay } from "@/lib/simple-chat/verify";
import { shownInsurer } from "@/lib/policies/insurer-name";
import { documentName } from "@/lib/policies/document-name";
import path from "node:path";
import { noSumText } from "../lib/benefit-table/headline";
import { askless, groupRiders, ridersLabel } from "../lib/benefit-table/rider-groups";
import { canFold } from "../lib/policies/fold-documents";
import { customerAnswerText, customerError, customerMessage, ANSWER_UNAVAILABLE } from "../components/customer-text";

let passed = 0;
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (error) { console.error(`  FAIL ${name}\n${error instanceof Error ? error.stack : error}`); process.exitCode = 1; }
}
const read = (f: string) => readFileSync(path.resolve(f), "utf8");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
/** Household-facing UI source: every page and component under app/ except
 * the operator, reviewer and admin (app/admin, allow-listed staff only; scripts/admin/console-test.ts) areas and API routes, plus the shell. The privacy
 * notice is left out on purpose: the law asks it to name the services that
 * receive a household's information (the model provider, the database), which
 * this test rightly keeps off every working screen. Its own test is
 * scripts/privacy/notice-test.ts. */
const CUSTOMER_FILES = [
  ...walk("app").filter((f) => f.endsWith(".tsx") && !/^app[\\/](operator|reviewer|admin|api)[\\/]/.test(f) && !/^app[\\/]privacy[\\/]page\.tsx$/.test(f)),
  "components/AppShell.tsx",
];
/** The text a person can read: string literals, template literals and JSX
 * text. Comments and identifiers are not shown to anyone. */
function visibleText(source: string): string {
  const noComments = source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1 ");
  const literals = noComments.match(/"[^"\n]*"|`[^`]*`|'[^'\n]*'/g) ?? [];
  const jsxText = noComments.match(/>[^<>{}\n]*[A-Za-z][^<>{}\n]*</g) ?? [];
  return [...literals, ...jsxText].join("\n");
}

const FORBIDDEN_ON_CUSTOMER_SCREENS: [RegExp, string][] = [
  [/re-?read all|re-?read (?:the|your|every) documents?|re-?reading the document/i, "re-read documents as a customer task"],
  [/re-?analy[sz]/i, "re-analyse as a customer task"],
  [/confirm this\b|table heading|confirm (?:a|the) heading/i, "confirm a table heading"],
  [/fix a row|>\s*Fix\s*<|"Fix"|add a row|save row|save my correction|re-check documents/i, "fix/add rows"],
  [/semantic search|pinecone|search index|embedding/i, "search status"],
  [/\bdatabase\b|\bqueue\b|job worker|\bscanner\b/i, "database/queue/scanner status"],
  [/reading model|answering model|local model|model calls?|which model|\bgpt-?\d|openai|gemini|anthropic|ollama/i, "model names or status"],
  [/\btokens\b|tokens? (?:in|out|used)|list price|per 1M|hard stop|quota|billing|provider/i, "provider cost, quota or billing detail"],
  [/\borg(?:anization|anisation)?[-_ ]id\b|org-[a-z0-9]{6,}/i, "organisation identifiers"],
  [/benefit rules? (?:read|on file)|conditions? read from|\bcontracts?\b.*\bread\b|pages? read|passages|pages stored|evidence batch|rows in the ledger|documents? read this month/i, "counts of internal rules, contracts, pages or batches"],
  [/ruled out|excluded or pending benefits|not applicable here/i, "long ruled-out lists"],
  [/confidence \$\{|confidence [0-9]/i, "extraction confidence scores"],
  [/Assessment ready|coroner's report\)/i, "claim status not from claimDisplayStatus"],
];

test("household screens carry no system work (grep of every page)", () => {
  const hits: string[] = [];
  for (const file of CUSTOMER_FILES) {
    const text = visibleText(read(file));
    for (const [pattern, what] of FORBIDDEN_ON_CUSTOMER_SCREENS) {
      const m = text.match(pattern);
      if (m) hits.push(`${file}: ${what} -- "${m[0]}"`);
    }
  }
  assert.deepEqual(hits, [], "customer screens must not show system work");
});

test("household screens never render a raw server error or a raw processing error", () => {
  const hits: string[] = [];
  for (const file of CUSTOMER_FILES) {
    const src = read(file);
    if (/\{\s*policy\.processing_error\s*\}|\{\s*doc\.processing_error\s*\}|review_reason\s*\?\?/.test(src)) hits.push(`${file}: raw processing error or review reason`);
    if (/e instanceof Error\s*\?\s*e\.message|error instanceof Error\s*\?\s*error\.message|err instanceof Error\s*\?\s*err\.message/.test(src)) hits.push(`${file}: raw caught error message`);
    // `throw new Error(payload.error || "...")` is fine: the throw is caught
    // and shown through customerError(). Anything else passing it on is not.
    if (/(?<!throw new Error\()(?:payload|data|json|res)\.error\s*(?:\|\||\?\?)\s*"/.test(src)) hits.push(`${file}: raw API error passed through`);
    if (/setError\(\s*(?:claimRes|res|data|payload)\.error\s*\)/.test(src)) hits.push(`${file}: raw API error set`);
  }
  // The reviewer area is staff-only, but its pages are not in CUSTOMER_FILES.
  assert.deepEqual(hits, []);
});

test("household navigation: no Usage & Cost, no operator or reviewer links; no service status panel", () => {
  const shell = read("components/AppShell.tsx");
  const nav = shell.slice(shell.indexOf("const nav"), shell.indexOf("];", shell.indexOf("const nav")));
  // Links only: an item's `also` list names pages that keep it highlighted (Account settings for /usage), not menu entries.
  // Any quote style ("/usage", '/usage', `/usage`), so a re-quoted link is still read.
  const links = [...nav.matchAll(/\bhref\s*:\s*(["'`])([^"'`]+)\1/g)].map((m) => m[2]);
  assert.ok(links.length >= 4, "the household menu was read");
  assert.ok(!links.includes("/usage"), "Usage is not in household navigation");
  assert.ok(!links.some((h) => h.startsWith("/operator") || h.startsWith("/reviewer")));
  assert.ok(!/services\.map|service-row|payload\.services/.test(shell), "no per-service status in the household shell");
  assert.match(shell, /const operatorNav/);
  assert.match(shell, /operatorArea \? operatorNav : nav/);
});

test("operator area exists and is gated by the staff authorization boundary", () => {
  const layout = read("app/operator/layout.tsx");
  assert.match(layout, /import \{ requireActiveClaimReviewer \} from "@\/lib\/claims\/reviewers\/boundary"/);
  assert.match(layout, /await requireActiveClaimReviewer\(\)/);
  assert.match(layout, /notFound\(\)/);
  assert.match(layout, /dynamic = "force-dynamic"/);
  for (const page of ["app/operator/page.tsx", "app/operator/documents/page.tsx", "app/operator/benefits/page.tsx", "app/operator/coverage/page.tsx"]) assert.ok(existsSync(page), page);
  // The diagnostics that left household screens are here.
  assert.match(read("app/operator/documents/page.tsx"), /Re-analyse/);
  assert.match(read("app/operator/documents/page.tsx"), /Add to semantic search/);
  assert.match(read("app/operator/benefits/page.tsx"), /Re-read all documents/);
  assert.match(read("app/operator/benefits/page.tsx"), /confirm this/);
  assert.match(read("app/operator/coverage/page.tsx"), />Fix</);
  const overview = read("app/operator/page.tsx");
  assert.match(overview, /usageByOperationAndModel\(null, since\)/);
  assert.match(overview, /budgetConfig\(\)/);
  assert.match(overview, /The provider enforces it; DearPolicy does not and cannot/);
  assert.match(overview, /Subscription price/);
});

test("claims list and claim detail render status and requested documents only from claimDisplayStatus()", () => {
  const list = read("app/claims/page.tsx");
  const detail = read("app/claims/[id]/page.tsx");
  for (const [name, src] of [["list", list], ["detail", detail]] as const) {
    assert.ok(!/\.status\s*===\s*"complete"/.test(src), `${name}: no status from raw claim status`);
    assert.match(src, /requestedDocuments/, `${name}: requested documents from display`);
    assert.match(src, /tone:"info"\|"waiting"\|"ready"|tone: "info" \| "waiting" \| "ready"/, `${name}: typed against the shared interface`);
  }
  assert.match(list, /const d=c\.display\?\?UNKNOWN/);
  assert.match(detail, /claim\.display\?\.label/);
  assert.ok(!/death certificate, police report, coroner/.test(list), "list action never names fixed death documents");
  assert.ok(!/fact\{factCount/.test(list) && !/factCount/.test(list), "no internal fact counts");
});

test("Benefits and Coverage pages: what documents establish, source collapsed, no repair tasks", () => {
  const benefits = read("app/schedule/page.tsx");
  const coverage = read("app/ledger/page.tsx");
  for (const src of [benefits, coverage]) {
    assert.match(src, /<details className="source-details">/);
    assert.ok(!/method:"PATCH"[\s\S]*needsReview:false|markCorrect|rereadAll|readAll\(|action:"read"\}\)\}\)\.then\(\(\)=>load/.test(src) || src === coverage, "no confirm/re-read flows");
    assert.ok(!/method:"DELETE"/.test(src), "no row deletion");
  }
  assert.match(benefits, /const held=\(b:Benefit\)=>!paysLine\(b\)\.established&&!\(b\.attention==="unreadable"&&CLARIFIABLE\.has\(b\.formulaKind\)\)/, "only rows with no amount used and nothing to answer are folded; an amount or a question stays open");
  assert.match(benefits, /const \{open,folded\}=splitHeld\(rows,held\);/, "one split, so each row is in exactly one list");
  // The open rows are shown as the first 12 and the rest (pinned below): no other path renders them, so none is dropped.
  assert.doesNotMatch(benefits, /\{open\.map\(item\)\}/);
  assert.match(benefits, /\{folded\.length>0&&<details className="schedule-held" data-testid="schedule-held" open=\{search\.trim\(\)!==""\}><summary>\{folded\.length===1\?"1 benefit":`\$\{folded\.length\} benefits`\} with no amount we can use yet<\/summary><ul className="benefit-list">\{folded\.map\(item\)\}<\/ul><\/details>\}/, "folded rows stay whole behind one control per policy, open while a search is typed");
  {
    const rows = [1, 2, 3, 4, 5, 6], { open, folded } = splitHeld(rows, (n) => n % 2 === 0);
    assert.deepEqual(open, [1, 3, 5]); assert.deepEqual(folded, [2, 4, 6]);
    assert.deepEqual([...open, ...folded].sort(), rows, "every row once");
    assert.deepEqual(splitHeld([], () => true), { open: [], folded: [] });
    const many = Array.from({ length: 150 }, (_, i) => i), before = [...many], sp = splitHeld(many, (n) => n % 3 === 0);
    assert.equal(sp.open.length + sp.folded.length, 150, "a long list loses no row");
    assert.deepEqual(many, before, "the input is not changed");
  }
  // A long policy: the first 12 benefits open, the rest whole and in order behind one control that opens while searching (Live tester 28 Nov: 33,330px).
  assert.match(benefits, /^const SHOWN_FIRST=12;$/m);
  assert.match(benefits, /const \{first,rest\}=splitAfter\(open,SHOWN_FIRST,b=>b\.attention==="unreadable"&&CLARIFIABLE\.has\(b\.formulaKind\)\);/, "a row that asks the household a question stays open (TE #653)");
  assert.match(benefits, /\{first\.length>0&&<ul className="benefit-list">\{first\.map\(item\)\}<\/ul>\}/);
  assert.match(benefits, /\{rest\.length>0&&<details className="schedule-more" data-testid="schedule-more" open=\{search\.trim\(\)!==""\}><summary>\{rest\.length===1\?"1 more benefit":`\$\{rest\.length\} more benefits`\}<\/summary><ul className="benefit-list">\{rest\.map\(item\)\}<\/ul><\/details>\}/);
  {
    const rows = Array.from({ length: 150 }, (_, i) => i), a = splitAfter(rows, 12);
    assert.deepEqual([...a.first, ...a.rest], rows, "no row lost or repeated, order kept");
    assert.equal(a.first.length, 12);
    assert.deepEqual(splitAfter([1, 2, 3], 12), { first: [1, 2, 3], rest: [] }, "a short policy has no control");
    assert.deepEqual(splitAfter([1, 2, 3, 4], 3), { first: [1, 2, 3], rest: [4] });
    assert.deepEqual(splitAfter([1, 2], 0), { first: [], rest: [1, 2] });
    assert.deepEqual(splitAfter([1, 2], -3), { first: [], rest: [1, 2] });
    assert.deepEqual(splitAfter([1, 2], Number.NaN), { first: [], rest: [1, 2] });
    assert.deepEqual(splitAfter([], 12), { first: [], rest: [] });
    // A row that waits for the household's answer, deep in the list, stays open, in its own place (Critic #653).
    const ask = splitAfter(rows, 12, (n) => n === 14 || n === 149);
    assert.deepEqual(ask.first, [...rows.slice(0, 12), 14, 149]);
    assert.deepEqual(ask.rest, rows.slice(12).filter((n) => n !== 14 && n !== 149));
    assert.equal(ask.first.length + ask.rest.length, 150);
    assert.deepEqual(splitAfter([1, 2, 3], 0, (n) => n === 2), { first: [2], rest: [1, 3] });
    assert.deepEqual(rows.length, 150, "the input is not changed");
  }
  {
    // Documents: the next step of a partly read file opens with the confirmed-details guidance once, on the first card that says it; later cards carry the rest (Live tester 28 Nov: said three times).
    const advice = readInPartAdvice(uncheckedPagesNote([4]))!;
    const used = "You can still ask about other details that can be confirmed. ";
    assert.equal(advice.next, used + advice.again, "the first card says all of it, unchanged");
    assert.ok(advice.again.startsWith("Use Read again to try the check once more."));
    assert.ok(!advice.again.includes(used));
    assert.doesNotMatch(advice.next, /Everything else in it is used|delete this one/);
    assert.match(advice.again, /Keep this document until a replacement is confirmed\.$/, "a later card still names the next step that can work");
    const policies = read("app/policies/page.tsx");
    assert.match(policies, /const firstReadInPartId = shown\.find\(\(p\) => p\.processing_status === "ready" && !isProcessing\(p\) && readInPartAdvice\(p\.processing_message\)\?\.next\)\?\.id \?\? null;/, "the first card that has a next step");
    assert.match(policies, /\{canManage \? \(policy\.id === firstReadInPartId \? part\.next : part\.again\) : OWNER_NEXT\}/);
    assert.match(policies, /<details className="warning-next" open=\{policy\.id === firstReadInPartId\}><summary>What can I do\?/, "the first card shows the next step open; later cards keep it one tap away");
  }
  assert.match(read("app/globals.css"), /\.schedule-more summary,\n\.schedule-held summary \{[^}]*min-height: 44px/);
  assert.match(read("app/globals.css"), /\.schedule-held summary \{[^}]*var\(--brand-ink\)[^}]*min-height: 44px/);
  assert.match(read("app/policies/page.tsx"), /Enter the PDF’s password and DearPolicy will read it\. The email it came with usually says what it is\./, "Documents: a locked PDF says where its password usually is (round 106)");
  assert.match(read("app/policies/page.tsx"), /same = sameName\(who, p\.name\)[^\n]*same && !p\.byPart \? ""/, "Documents: a name matched to a person of the same name is shown once, never 'Name (Name)' (Live tester 28 Nov)");
  assert.ok(sameName("Tan Yi Chuen, Desmond", "Tan Yi Chuen Desmond") && sameName("ONG PEI LIN CHARMAINE", "Ong Pei Lin Charmaine") && sameName(" José  Garcia ", "jose garcia".replace("jose", "josé")));
  // Different people never collapse: accents, joined words, digits, width forms and an empty name are all different names (TE #650).
  for (const [a, b] of [["José Garcia", "Jose Garcia"], ["Li Wei", "Liwei"], ["Anne-Marie", "AnneMarie"], ["Aisha 2", "Aisha 3"], ["ＡＩＳＨＡ", "AISHA"], ["O'Neil", "ONeil"], ["Tan Ah", "Tan Ah Kow"]]) assert.ok(!sameName(a, b), `${a} / ${b}`);
  for (const [a, b] of [["José Garcia".normalize("NFD"), "José Garcia".normalize("NFC")], ["O’Neil", "O'Neil"], ["Anne-Marie Lee", "Anne Marie Lee"], ["Ng.", "ng"]]) assert.ok(sameName(a, b), `${a} / ${b}`);
  assert.ok(!sameName("Tan Desmond", "Desmond Tan") && !sameName("Aisha", "Aisha Tan") && !sameName("", "") && !sameName("Bob Lim", "Aisha Tan"), "other words, another order or an empty name are not the same name");
  const records = read("app/records/page.tsx");
  assert.match(records, /setTimeout\(\(\)=>setSlow\(true\),4000\)/, "Records: after a few seconds the wait says it is still working");
  assert.match(records, /role="status">Loading what your cover costs…\{slow\?" Still working\. This is taking longer than usual\.":""\}<\/div>/);
  assert.ok(!/schedule-summary/.test(benefits) && !/schedule-summary/.test(coverage), "no internal counts summary");
  // The one clarification: an unreadable amount, only for simple amounts.
  assert.match(benefits, /attention==="unreadable"&&CLARIFIABLE\.has/);
  assert.ok(!/attention==="confirm"&&<button/.test(benefits));
  assert.ok(!/method:"POST"[^\n]*action:"add"|setAdding/.test(coverage), "no manual rows");
});

test("chat: one direct answer, collapsed sources, plain uncertainty, one next step, no internals", () => {
  const chat = read("app/chat/page.tsx");
  assert.match(chat, /<details className="citations"><summary>Sources<\/summary>/);
  assert.ok(!/citations\.length\} sources/.test(chat));
  assert.ok(!/scenarioClassifications/.test(chat), "no classification internals");
  assert.ok(!/policyReview/.test(chat), "no per-contract page/passage table");
  assert.ok(!/excludedBenefits/.test(chat), "no ruled-out list");
  assert.ok(!/reviewerRequirements/.test(chat), "no reviewer routing");
  assert.match(chat, /uniqueSteps\(answer\?\.nextSteps\)/);
  assert.match(chat, /shown\(steps\[0\]\)/);
  assert.match(chat, /customerAnswerText\(message\.content\)/);
  assert.match(chat, /customerMessage\(p\?\.stage,/);
});

test("Plan usage page: allowance only, no infrastructure", () => {
  const usage = read("app/usage/page.tsx");
  const text = visibleText(usage);
  assert.ok(!/model|token|routing|hard stop|cost|\$/i.test(text.replace(/\$\{/g, "")), "no model, token, routing or cost text");
  // The household's own plan (Free, Plus or Family; lib/plans/catalogue.ts): its question allowance is shown.
  assert.match(usage, /questionsPerMonth/);
  // Plan usage is reached from the Account settings tabs (Household, People, Plan usage).
  assert.match(read("components/account-tabs.tsx"), /\bhref\s*:\s*(["'`])\/usage\1/);
  assert.match(read("app/household/page.tsx"), /<AccountTabs/);
});

test("Plan usage page: over the allowance is said in words, and the payment line only appears when payment is open", () => {
  const usage = read("app/usage/page.tsx");
  assert.match(usage, /const beyond=included!=null&&used>included;/);
  assert.match(usage, /beyond\?`\$\{used\} used, \$\{included\} included`:`\$\{used\} of \$\{included\}`/);
  assert.match(usage, /\{limit\?<small data-testid=\{testId\+"-limit"\}>\{limit\}<\/small>:beyond&&over\?<small data-testid=\{testId\+"-over"\}>\{over\}<\/small>:null\}/);
  assert.equal((usage.match(/That is more than the \$\{plan\.name\} plan includes\. Your documents and earlier answers are still here\./g) ?? []).length, 1, "documents");
  assert.equal((usage.match(/That is more than the \$\{plan\.name\} plan includes\. Your earlier answers are still here\./g) ?? []).length, 1, "questions");
  assert.match(usage, /aria-valuetext=\{beyond\?`\$\{used\} used, \$\{included\} included`:undefined\}/);
  assert.match(usage, /\{sub\.billingEnabled\?<p>\{PLANS\.plus\.name\} and \{PLANS\.family\.name\} are paid through Stripe&rsquo;s secure page\./);
  assert.match(usage, /are not open for purchase yet\./);
});

test("Plan usage page: a meter at its limit says what stopped and what to do, from the same sentence the refusal uses, and only where limits are enforced", () => {
  const usage = read("app/usage/page.tsx");
  assert.match(usage, /if\(!sub\|\|!sub\.limitsEnforced\|\|c\.allowed\)return undefined;/);
  assert.match(usage, /const m=sub\.isOwner\?c:limitForMember\(c\);/);
  // A Family household is refused at its fair-use ceiling too, so its documents meter speaks as well.
  assert.match(usage, /const documentsLimit=sub&&plan&&Number\.isFinite\(sub\.documentsKept\)\?refusal\(/);
  assert.match(usage, /const questionsLimit=sub&&plan&&Number\.isFinite\(sub\.questionsThisMonth\)\?refusal\(/);
  const family = checkDocumentLimit("family", 100, false);
  assert.equal(family.allowed, false);
  assert.equal(checkDocumentLimit("family", 99, false).allowed, true);
  assert.match(usage, /checkDocumentLimit\(plan\.id,sub\.documentsKept,sub\.billingEnabled\)/);
  assert.match(usage, /checkQuestionLimit\(plan\.id,sub\.questionsThisMonth,new Date\(\),sub\.billingEnabled\)/);
  assert.match(usage, /testId="plan-documents" limit=\{documentsLimit\}/);
  assert.match(usage, /testId="plan-questions" limit=\{questionsLimit\}/);
  const free = checkDocumentLimit("free", 5, false);
  assert.equal(free.allowed, false);
  if (!free.allowed) assert.match(free.message, /Plus is coming soon\. For now, delete a document/);
  assert.equal(checkDocumentLimit("free", 4, false).allowed, true);
  const q = checkQuestionLimit("free", 10, new Date("2026-12-02T00:00:00Z"), false);
  assert.equal(q.allowed, false);
  if (!q.allowed) assert.match(q.message, /Plus is coming soon\./);
  const member = limitForMember(checkQuestionLimit("free", 10, new Date(), true));
  if (!member.allowed) assert.match(member.message, /The household’s owner can upgrade to Plus/);
});

test("Payments summary counts each person at once, in the family's order, sharing one memo of promises", () => {
  const route = read("app/api/premiums/summary/route.ts");
  assert.match(route, /await Promise\.all\(family\.rows\.map\(async \(m\) =>/);
  assert.ok(!/for \(const m of family\.rows\)/.test(route), "no one-after-another loop");
  assert.match(route, /countedPremiums\(accountId, \{ id: m\.id[^\n]*covers \? covers\.get\(m\.id\) \?\? \[\] : null, memo, waiting\)/);
  assert.match(read("lib/policies/premium-summary.ts"), /memo\.filed \?\?= filedPremiums\(accountId\)/, "the shared read is a promise stored before any await");
});

test("Payments summary reports where its time goes as numbers only, in a Server-Timing header", () => {
  const route = read("app/api/premiums/summary/route.ts");
  assert.match(route, /"Server-Timing": timing/);
  assert.match(route, /auth;dur=\$\{afterAuth - started\}, family;dur=[^`]*table;dur=[^`]*people;dur=[^`]*total;dur=/);
  assert.match(route, /\$\{first \? "cold" : "warm"\};dur=0/);
  assert.ok(!/console\.info\([^)]*(display_name|accountId|household)/.test(route), "the log line carries no name or id");
  // A refused request must not use up the instance's "cold" answer: the count comes after sign-in.
  assert.ok(route.indexOf("await requireHouseholdContext(request)") > -1 && route.indexOf("served++") > route.indexOf("await requireHouseholdContext(request)"), "served++ follows sign-in");
  assert.equal((route.match(/served\+\+/g) ?? []).length, 1, "counted once");
  assert.match(route, /const first = served\+\+ === 0;/);
  assert.match(route, /total;dur=\$\{done - started\}/, "total is milliseconds from the start of the request");
  // The table step's parts are numbers only too: each mark is passed through Number().
  assert.match(route, /\$\{COUNT_MARK\.test\(step\) \? "n" : "t"\}_\$\{step\};dur=\$\{Number\(ms\) \|\| 0\}/);
  assert.match(route, /const COUNT_MARK = \/\^\(\?:checkedHere\|printDiffers\|keep_\[a-z\]\+\)\$\/;/);
});

test("sign-in: form values read at submit, button disabled only while busy, one navigation", () => {
  const login = read("app/login/page.tsx").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(login, /new FormData\(e\.currentTarget\)/);
  assert.match(login, /disabled=\{busy\}/);
  assert.ok(!/disabled=\{busy \|\| !email/.test(login));
  assert.ok(!/router\.refresh\(\)/.test(login) && !/router\.push\(/.test(login), "no push+refresh double navigation");
  assert.match(login, /window\.location\.assign\(/);
  assert.match(login, /method="post"/);
  assert.match(login, /name="email"/);
  assert.match(login, /name="password"/);
});

test("customerMessage: the server's signed-out answer is said in plain words, and nothing else is caught by it", async () => {
  const { SIGNED_OUT_MESSAGE, isSignedOutAnswer } = await import("../components/customer-text");
  for (const raw of ["No household", "No household."]) assert.equal(customerMessage(raw, "fallback"), "You\u2019re not in this household now. Refresh the page to go on.");
  assert.equal(SIGNED_OUT_MESSAGE, "You\u2019ve been signed out. Sign in again to carry on.");
  for (const raw of ["Not authenticated", "Not authenticated.", " not authenticated "]) {
    assert.equal(customerMessage(raw, "fallback"), SIGNED_OUT_MESSAGE);
    assert.equal(isSignedOutAnswer(raw), true);
  }
  // A person who IS signed in and is asked to confirm it, a wrong password and any other message keep their own words.
  for (const other of ["Please sign in again to confirm it's you before continuing.", "Incorrect email or password.", "This person is not authenticated yet", "Enter a full name."]) {
    assert.equal(customerMessage(other, "fallback"), other);
    assert.equal(isSignedOutAnswer(other), false);
  }
  assert.equal(isSignedOutAnswer(undefined), false);
  // The shell watches every household page for it, and never the signed-out pages.
  const shell = readFileSync(new URL("../components/AppShell.tsx", import.meta.url), "utf8");
  assert.match(shell, /\{!signedOutPage && <SignedOutNotice path=\{pathname\} \/>\}/);
});

test("signed-out notice: every route that answers without a sign-in is left out of its watch", () => {
  // A good answer from a watched route clears the notice, so a route that answers signed out must not be watched
  // (components/signed-out-notice.tsx `watched`). A new public route has to be added there, or this fails.
  const publicRoutes: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === "route.ts" && /ROUTE_AUTH = "public"/.test(readFileSync(full, "utf8"))) publicRoutes.push("/" + path.relative("app", path.dirname(full)).split(path.sep).join("/"));
    }
  };
  walk(path.resolve("app/api"));
  assert.ok(publicRoutes.length >= 3, publicRoutes.join(","));
  const leftOut = (p: string) => p.startsWith("/api/auth/") || p === "/api/login" || p === "/api/health";
  assert.deepEqual(publicRoutes.filter((p) => !leftOut(p)), []);
  const notice = read("components/signed-out-notice.tsx");
  assert.match(notice, /!url\.pathname\.startsWith\("\/api\/auth\/"\) && url\.pathname !== "\/api\/login" && url\.pathname !== "\/api\/health"/);
});

test("customerError(): a lost connection reads plainly in every browser's words, and a fault of ours doesn't pass for one", async () => {
  const { customerError } = await import("../components/customer-text");
  const { NO_CONNECTION_MESSAGE } = await import("../components/customer-fetch");
  // Chrome, then two of Safari's, then Firefox (Test engineer, PR 1512: only Chrome's was tested).
  for (const words of ["Failed to fetch", "Load failed", "The network connection was lost.", "NetworkError when attempting to fetch resource."]) assert.equal(customerError(new TypeError(words), "fallback"), NO_CONNECTION_MESSAGE, words);
  assert.notEqual(customerError(new TypeError("Cannot read properties of undefined"), "fallback"), NO_CONNECTION_MESSAGE);
  assert.notEqual(customerError(new Error("Load failed"), "fallback"), NO_CONNECTION_MESSAGE, "only the browser's own kind of error");
});

test("send(): a button's request always comes back with an answer the screen can show", async () => {
  const { send, NO_CONNECTION_MESSAGE } = await import("../components/customer-fetch");
  assert.equal(NO_CONNECTION_MESSAGE, "DearPolicy couldn\u2019t be reached. Check your connection and try again.");
  assert.equal(customerMessage(NO_CONNECTION_MESSAGE, "fallback"), NO_CONNECTION_MESSAGE, "the sentence is fit to show as it is");
  const real = globalThis.fetch;
  try {
    // The connection is lost: no throw, an answer that is not ok, with the plain sentence.
    globalThis.fetch = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
    const lost = await send("/api/family", { method: "POST" });
    assert.equal(lost.ok, false);
    assert.equal(lost.status, 503);
    assert.deepEqual(await lost.json(), { error: NO_CONNECTION_MESSAGE, noConnection: true });
    // A request the page cancelled itself is not a lost connection.
    globalThis.fetch = (async () => { throw new DOMException("cancelled", "AbortError"); }) as typeof fetch;
    await assert.rejects(() => send("/api/family"), (e: unknown) => e instanceof DOMException && e.name === "AbortError");
    // A gateway's web page: same status, an empty JSON body, so the screen's own fallback words are used.
    globalThis.fetch = (async () => new Response("<html>Bad gateway</html>", { status: 502, headers: { "content-type": "text/html" } })) as typeof fetch;
    const page = await send("/api/household", { method: "PATCH" });
    assert.equal(page.status, 502);
    assert.deepEqual(await page.json(), {});
    globalThis.fetch = (async () => new Response("<html>Server error</html>", { status: 500 })) as typeof fetch;
    const broken = await send("/api/household", { method: "PATCH" });
    assert.equal(broken.status, 500);
    assert.deepEqual(await broken.json(), {});
    // "200" with a page that is not ours (a guest Wi-Fi's sign-in page): nothing was saved, so it is never ok.
    globalThis.fetch = (async () => new Response("<html>Sign in to this Wi-Fi</html>", { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch;
    const captive = await send("/api/family", { method: "POST" });
    assert.equal(captive.ok, false);
    assert.equal(captive.status, 502);
    assert.deepEqual(await captive.json(), { error: NO_CONNECTION_MESSAGE, noConnection: true });
    // A good answer with no body stays good.
    for (const empty of ["", "  \n"]) {
      globalThis.fetch = (async () => new Response(empty, { status: 200 })) as typeof fetch;
      const none = await send("/api/x", { method: "POST" });
      assert.equal(none.ok, true);
      assert.deepEqual(await none.json(), {});
    }
    // A normal answer passes through unchanged, ok or not.
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: "Enter a full name." }), { status: 400, headers: { "content-type": "application/json" } })) as typeof fetch;
    const refused = await send("/api/family", { method: "POST" });
    assert.equal(refused.status, 400);
    assert.deepEqual(await refused.json(), { error: "Enter a full name." });
    globalThis.fetch = (async () => new Response(JSON.stringify({ member: { id: "m1" } }), { status: 201 })) as typeof fetch;
    const made = await send("/api/family", { method: "POST" });
    assert.equal(made.ok, true);
    assert.deepEqual(await made.json(), { member: { id: "m1" } });
    globalThis.fetch = (async () => new Response(null, { status: 204 })) as typeof fetch;
    assert.equal((await send("/api/x", { method: "DELETE" })).status, 204);
    // A request that is never answered has an end: after the limit it comes back as not reached (Critic, PR 1409).
    const hang = ((_input: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    })) as typeof fetch;
    globalThis.fetch = hang;
    const started = Date.now();
    const never = await send("/api/family", { method: "POST", timeoutMs: 40 });
    assert.equal(never.ok, false);
    assert.equal(never.status, 504);
    assert.equal((await never.json()).error, NO_CONNECTION_MESSAGE);
    assert.ok(Date.now() - started < 2000);
    // So does an answer whose first byte came and whose rest never does.
    globalThis.fetch = ((_input: unknown, init?: RequestInit) => Promise.resolve(new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode("{")); init?.signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError"))); },
    }), { status: 200 }))) as typeof fetch;
    const half = await send("/api/family", { method: "POST", timeoutMs: 40 });
    assert.equal(half.status, 504);
    // A request the page itself cancels is still the page's to handle, before or during the request.
    globalThis.fetch = hang;
    const mine = new AbortController();
    const cancelled = send("/api/family", { signal: mine.signal, timeoutMs: 5000 });
    mine.abort();
    await assert.rejects(() => cancelled, (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  } finally { globalThis.fetch = real; }
  assert.match(read("components/customer-fetch.ts"), /SEND_TIMEOUT_MS = 30_000/);
  // The Family and Account settings buttons all go through it: none of their changes is sent with a bare fetch.
  for (const file of ["app/family/page.tsx", "components/household-access.tsx", "app/household/page.tsx"]) {
    const source = read(file);
    assert.doesNotMatch(source, /await fetch\([^)]*\{\s*method:/, file);
    assert.doesNotMatch(source, /await fetch\(`[^`]*`, \{ method:/, file);
    assert.match(source, /await send\(/, file);
  }
});

test("customerMessage/customerAnswerText: the endowment defect fixture never reaches a household", () => {
  const raw = "429 You exceeded your current quota, please check your plan and billing details. For more information on this error, read the docs: https://platform.openai.com/docs/guides/error-codes/api-errors. (org-AbCdEf1234567890 insufficient_quota)";
  assert.equal(customerMessage(raw, "fallback"), "fallback");
  assert.equal(customerAnswerText(raw), ANSWER_UNAVAILABLE);
  assert.equal(customerAnswerText("Your endowment plan matures on 1 March 2031 (page 2)."), "Your endowment plan matures on 1 March 2031 (page 2).");
  assert.equal(customerAnswerText("The fracture benefit is S$400 per fracture (page 4)."), "The fracture benefit is S$400 per fracture (page 4).");
  for (const leak of ["connect ECONNREFUSED 127.0.0.1:5432", "relation \"policy_benefits\" does not exist", "Gemini API error: RESOURCE_EXHAUSTED", "Request failed with status code 500", "TypeError: Cannot read properties of undefined (reading 'id')", "Database error"]) {
    assert.equal(customerMessage(leak, "fallback"), "fallback", leak);
    assert.equal(customerError(new Error(leak), "fallback"), "fallback", leak);
  }
  for (const plain of ["Incorrect email or password.", "Files must be 50 MB or smaller.", "This exact document is already in DearPolicy.", "Add the people your policies cover on the Family page first, then upload this document again."]) {
    assert.equal(customerMessage(plain, "fallback"), plain);
  }
  assert.equal(customerMessage(undefined, "fallback"), "fallback");
  assert.equal(customerMessage("x".repeat(400), "fallback"), "fallback");
});

test("a household with no people is asked to add them before choosing a file, never refused after the upload", () => {
  const page = read("app/policies/page.tsx");
  assert.match(page, /loaded && familyKnown && !family\.length \? <div className="upload-form" data-testid="upload-needs-family">/);
  // A failed family fetch is not an empty family: the prompt shows only when the list was read (TE #416).
  assert.match(page, /send\("\/api\/family", \{ cache: "no-store" \}\)\.then\(async \(r\) => r\.ok \? r\.json\(\) : null\)/);
  assert.match(page, /if \(Array\.isArray\(f\?\.family\)\) \{ setFamily\(f\.family\); setFamilyKnown\(true\); \}/);
  assert.equal((page.match(/setFamilyKnown\(/g) ?? []).length, 1, "nothing else says the list is known");
  // The empty Library under the prompt points to no upload "above" (TE #416).
  // The prompt above already says to add people first: the list says only that there are none (value audit round 30).
  assert.match(page, /!canManage \|\| \(familyKnown && !family\.length\) \? "No documents yet\." :/);
  assert.match(page, /data-testid="upload-needs-family"[\s\S]{0,600}href="\/family"/);
  assert.match(read("app/api/policies/upload/accept.ts"), /Add the people your policies cover on the Family page first/);
});

test("'not found in the uploaded documents' never becomes 'not covered' on household screens", () => {
  for (const file of ["app/page.tsx", "app/coverage/page.tsx"]) {
    const text = visibleText(read(file));
    assert.ok(!/"Not covered"|>Not covered</.test(text), `${file} says "Not covered"`);
  }
  assert.ok(!/x\.currency\?\?"SGD"/.test(read("app/coverage/page.tsx")), "no assumed currency");
});

test("the empty Ask screen shows how to say what happened, and counts only documents already read", () => {
  const page = read("app/chat/page.tsx");
  assert.match(page, /For a claim, say who and what happened\./);
  assert.doesNotMatch(page, /my daughter was admitted/, "the example fits any household, with or without children (TE2 round 114 #3)");
  // Ready means finished reading AND a clean scan result, the same two statuses /api/policies uses for "clean".
  assert.match(page, /const READABLE_SCANS=new Set\(\["scan_clean","not_scanned_prototype"\]\)/);
  assert.match(page, /ready:policies\.filter\(p=>p\.processing_status==="ready"&&READABLE_SCANS\.has\(p\.quarantine_status\?\?""\)\)\.length/);
  assert.match(read("app/api/policies/route.ts"), /quarantine_status IN \('scan_clean','not_scanned_prototype'\)/);
  // The "still being read" count skips a rejected scan by its real name (it was "rejected", which no document ever has).
  assert.match(page, /\?\?"scan_clean"\)!=="scan_rejected"/);
  assert.ok(!/!=="rejected"/.test(page), "no comparison against a status no document has");
  // No count line: it repeated what the lines after it say (TE2 rounds 62 and 63).
  assert.ok(!page.includes("DearPolicy has read so far"), "no count of documents read");
  assert.match(page, /ready>0&&partly>0\?<p className="chat-library-note" data-testid="chat-ready-note">/);
  assert.match(page, /import \{ documentReadLabel, waitsForPassword \} from "@\/lib\/documents\/upload-problems"/);
  assert.match(page, /partly:policies\.filter\(p=>p\.processing_status==="ready"&&READABLE_SCANS\.has\(p\.quarantine_status\?\?""\)&&!documentReadLabel\(/);
  // Says what a partly read document means for answers (docs/copy.md), then where to fix it.
  assert.ok(page.includes('{partly===1?"One document is":`${partly} documents are`} partly read.'), "singular and plural, only when some document is partly read");
  assert.match(page, /Answers may miss details from the unread parts\. <Link className="text-link" href="\/policies">See Documents<\/Link>/);
  const welcome = page.slice(page.indexOf("function ChatWelcome"), page.indexOf("function ChatContent"));
  assert.ok(!/S\$|\$\d|covered|not covered/i.test(welcome.replace(/Answers use|say who and what/g, "")), "the welcome promises no amount or verdict");
});

test("the empty Ask screen never invites a question when nothing was read or is being read, and says a locked PDF needs its password (new-household score, 15 Dec)", () => {
  const page = read("app/chat/page.tsx");
  assert.match(page, /function nothingToAnswer\(library:Pick<Library,"total"\|"ready"\|"reading">\):boolean\{\n  return library\.total>0&&library\.ready===0&&library\.reading===0;\n\}/);
  assert.match(page, /\{library&&nothingToAnswer\(library\)\?<p data-testid="chat-nothing-readable"><strong>Nothing can be answered yet\.<\/strong>/);
  // True whether the uploads failed or only wait for a password (TE LOW, PR 824).
  // A member is told the uploads are the household's and that the owner acts on them (new-household score round 7).
  // Each failed upload has its own line with its step, so the general step is said only for uploads those lines leave out (TE2 round 31 #4).
  assert.match(page, /\{library\.failed\.length<library\.total\?<> \{role==="member"\?"The household owner can see what to do for each one on Documents\.":"Documents shows what to do for each one\."\}<\/>:null\}<\/p>/);
  assert.doesNotMatch(page, /DearPolicy answers only from documents it has read, and none of/);
  assert.match(page, /\{role==="member"\?<>The household owner can enter \{locked\.length===1\?"it":"them"\} on <Link/, "a member is never told to enter a password they can't");
  // The locked count is the Documents page's own rule, from the stored reason.
  assert.match(page, /locked:waitsForPassword\(\{processing_status:"failed",processing_error:p\.processing_error\?\?null\}\)/);
  assert.match(page, /const locked=library\?\.failed\.filter\(f=>f\.locked\)\?\?\[\], unreadable=library\?\.failed\.filter\(f=>!f\.locked\)\?\?\[\];/);
  assert.match(page, /its password before answers can use it\./);
  assert.match(page, /PDFs need their passwords before answers can use them\./);
  // A locked PDF is never in the "couldn't be read" count.
  assert.match(page, /\{library&&unreadable\.length\?<p className="chat-library-note">\{unreadable\.length===1/);
});

test("the appearance toggle keeps one name; its pressed state says which appearance is on", () => {
  const shell = read("components/AppShell.tsx");
  const button = shell.match(/<button[^>]*className="theme-toggle icon-only"[^>]*>/)?.[0] ?? "";
  assert.ok(button, "theme toggle button found");
  // A pressed toggle whose name flips ("Switch to light" while pressed) reads as a contradiction to a screen reader.
  assert.match(button, /aria-pressed=\{dark\}/);
  assert.match(button, /aria-label="Dark appearance"/);
  assert.ok(!/Switch to (light|dark) appearance/.test(shell), "the name does not flip with the state");
});

test("a folder's Remove button says it takes the document out of the policy, not off file", () => {
  const folders = read("components/policy-folders.tsx");
  // Beside a document's own Delete, a bare "Remove" reads as the same thing (Live tester pass 14): the idle button names what it does.
  // Each accessible name begins with its visible words (WCAG 2.5.3), the document after it.
  assert.match(folders, /aria-label=\{`Remove from policy: \$\{docName\(d\.policyId\)\}`\} onClick=\{\(\) => setArmed\(d\.policyId\)\}>Remove from policy<\/button>/);
  assert.match(folders, /aria-label=\{`Remove from this policy: \$\{docName\(d\.policyId\)\}`\} onClick=\{\(\) => void patch\(\{ remove: \[d\.policyId\] \}[^\n]*>Remove from this policy<\/button>/);
  assert.ok(!/>Remove<\/button>/.test(folders.slice(0, folders.indexOf("function useChoice"))), "no bare Remove button on a folder's documents");
  assert.match(folders, /Removed it from \$\{title\}\. It is still on file\./);
  // The longer label must not squeeze a long title on a narrow phone: below 400px the action sits under the title.
  assert.match(read("app/globals.css"), /@media \(max-width: 400px\) \{\s*\.folder-docs li \{ grid-template-columns: 1fr; \}/);
});

test("a document's Details panel writes dates and amounts as the rest of the site does, and never repeats a benefit's name (27 Nov live check)", () => {
  const page = read("app/policies/page.tsx");
  // Dates: "19 October 2026", never "2026-10-19"; anything that is not a date is shown as written.
  assert.match(page, /const detailDate = \(value: unknown\): string => isoDateWords\(value\) \?\? showValue\(value\);/);
  assert.match(page, /data-testid="detail-expiry">\{detailDate\(d\.renewalOrExpiryDate\)\}/);
  assert.match(page, /data-testid="detail-effective">\{detailDate\(d\.effectiveDate\)\}/);
  assert.doesNotMatch(page, /\{showValue\(d\.(?:effectiveDate|renewalOrExpiryDate)\)\}/);
  // Amounts: the one money format (S$300,000), which says so when no currency is stated.
  assert.match(page, /function reviewAmount\([^)]*\): string \{\s*if \(amount == null \|\| \(typeof amount === "string" && amount\.trim\(\) === ""\) \|\| !Number\.isFinite\(Number\(amount\)\)\) return "—";[\s\S]*?formatMoney\(numeric, currency\);/);
  assert.doesNotMatch(page, /\$\{currency\} \$\{numeric\.toLocaleString\(\)\}/);
  assert.match(page, /\(typeof amount === "string" && amount\.trim\(\) === ""\)/, "an empty amount is a dash too");
  assert.match(page, /numeric < 0 \? "-" \+ formatMoney\(-numeric, currency\)/, "a refund keeps its currency mark");
  assert.match(page, /\$\{detailDate\(p\.payment_date\)\}/, "the premium list's dates are written the same way");
  assert.match(read("e2e/ingestion-tests/document-ingestion.spec.ts"), /detail-expiry"\]'\)\)\.toContainText\("1 January 2027"\)/);
  // A benefit whose product name is its own category is named once.
  assert.match(page, /c\.product_name && c\.product_name\.trim\(\)\.toLowerCase\(\) !== c\.category\.trim\(\)\.toLowerCase\(\)/);
});

test("isoDateWords writes the document's own day, never through a Date, and leaves anything else to the caller (TE #630)", () => {
  assert.equal(isoDateWords("2026-10-19"), "19 October 2026");
  assert.equal(isoDateWords("2026-10-19T23:30:00-05:00"), "19 October 2026");
  assert.equal(isoDateWords("2028-02-29"), "29 February 2028");
  assert.equal(isoDateWords("2026-01-05"), "5 January 2026", "no leading zero");
  for (const v of ["19/10/2026", "10/19/2026", "2026-13-01", "2026-10", "garbage", "", null, undefined, 20261019]) assert.equal(isoDateWords(v), null, String(v));
});

test("the Policy currency rule stays in sign-up, setup and household settings, not standalone landing copy", () => {
  const page = read("app/household/page.tsx");
  assert.match(page, /Amounts printed with only “\$” or no currency are read in this currency\. A currency printed in the document, such as S\$ or US\$, comes first\./);
  assert.doesNotMatch(page, /left as they are/, "a bare $ is never said to be left alone");
  assert.match(page, /Until you choose, DearPolicy doesn\\u2019t assume one\./);
  const signup = read("app/signup/SignupForm.tsx");
  assert.match(signup, /<select id="su-currency"[^>]*required[^\n]*aria-describedby="su-currency-hint"/);
  assert.match(signup, /Used for amounts without a currency\. Change it later in Account settings\./);
  const setup = read("app/update-password/page.tsx");
  assert.match(setup, /<select id="up-currency"[^>]*required[^\n]*aria-describedby="up-currency-hint"/);
  assert.match(setup, /Used only for amounts a document prints without a currency\. A currency the document prints always comes first\. You can change it later in Account settings\./);
  assert.match(read("components/household-currency-prompt.tsx"), /DearPolicy uses it only for amounts a document prints without a currency\. A currency the document prints always comes first\./);
  assert.doesNotMatch(read("app/welcome/page.tsx"), /We keep the currency shown|currency you choose at sign-up|landing-fineprint|FINE_PRINT/);
});

test("the pricing section does not promise an upgrade the app cannot sell yet (DC 27 Nov)", () => {
  const pricing = read("components/public/pricing-section.tsx");
  assert.match(pricing, /<summary>Plus and Family <span>Coming soon<\/span><\/summary>/);
  assert.match(pricing, /data-testid="pricing-start-free"/);
  assert.match(read("app/welcome/page.tsx"), /No card needed\./);
  assert.doesNotMatch(pricing, /Upgrade any time/);
});

test("a recent cover whose benefit is 'subject to the waiting period' says so on Coverage, with no length, date or verdict (Live tester 27 Nov)", () => {
  const now = new Date("2026-11-27T04:00:00Z");
  const row = { benefit: "3.1 Critical Illness Benefit", conditions: ["This benefit is subject to the waiting period as stated in Clause 8."] };
  const note = waitingNote({ startDate: "19/10/2026" }, [row], now);
  assert.equal(note, "This cover began less than a year ago, so a waiting period may still apply.");
  // A printed waiting period with its length is already on the card: no second line (value audit, 16 Dec).
  const printedRow = { benefit: "x", conditions: ["A waiting period of 90 days applies to the Critical Illness Benefit."] };
  assert.equal(waitingNote({ startDate: "19/10/2026" }, [printedRow], now), null);
  assert.equal(waitingNote({ startDate: "19/10/2026" }, [row, printedRow], now), note, "one row printing its length doesn't cover another row that prints none (Critic LOW, 928)");
  assert.equal(waitingNote({ startDate: "19/10/2026" }, [{ benefit: "y", conditions: ["A waiting period applies to claims within 30 days of discharge."] }], now), note, "a number not beside the waiting period isn't its length (Critic LOW, 928)");
  for (const printed of ["A 30-day waiting period applies.", "Waiting period: 120 days. It applies to illness.", "Subject to a waiting period of 2 years."])
    assert.equal(waitingNote({ startDate: "19/10/2026" }, [{ benefit: "CI", conditions: [printed] }], now), null, printed);
  assert.ok(!/\d|S\$/.test(note!), "no length, date or amount: the card cannot know them");
  assert.equal(waitingNote({ startDate: "19 October 2026" }, [row], now), note, "any printed date format");
  assert.equal(waitingNote({ startDate: "2026-10-19" }, [row], now), note);
  assert.equal(waitingNote({ startDate: "19/10/2024" }, [row], now), null, "a cover older than a year is past every waiting period");
  assert.equal(waitingNote({ startDate: "27/11/2025" }, [row], now), null, "exactly a year");
  assert.notEqual(waitingNote({ startDate: "28/11/2025" }, [row], now), null, "a day inside the year");
  assert.equal(waitingNote({ startDate: null }, [row], now), null, "no printed start: not judged new");
  assert.equal(waitingNote({ startDate: "garbage" }, [row], now), null);
  assert.equal(waitingNote({ startDate: "19/12/2026" }, [row], now), null, "a start date still ahead says nothing");
  assert.equal(waitingNote({ startDate: "19/10/2026" }, [{ benefit: "Death Benefit", conditions: ["Payable once"] }], now), null, "no waiting period named");
  assert.equal(waitingNote({ startDate: "19/10/2026" }, [{ benefit: "Waiting period benefit", conditions: [] }], now), null, "a title alone says nothing about this cover");
  for (const denied of ["No waiting period applies to accidental death.", "Waiting period: nil", "The waiting period is waived for accidents.", "Not subject to any waiting period", "Waiting period: none", "Without a waiting period.", "The waiting period does not apply to accidents.", "Waiting period: N/A"])
    assert.equal(waitingNote({ startDate: "19/10/2026" }, [{ benefit: "Death", conditions: [denied] }], now), null, denied);
  for (const applies of ["This benefit is subject to the waiting period as stated in Clause 8.", "Payable after the waiting period stated in the policy."])
    assert.notEqual(waitingNote({ startDate: "19/10/2026" }, [{ benefit: "CI", conditions: [applies] }], now), null, applies);
  // Its length printed beside it is already on the card: no second line (value audit, 16 Dec).
  for (const printed of ["A 90 day waiting period applies.", "Payable after the waiting period of 90 days."])
    assert.equal(waitingNote({ startDate: "19/10/2026" }, [{ benefit: "CI", conditions: [printed] }], now), null, printed);
  const at = (c: string) => waitingNote({ startDate: "19/10/2026" }, [{ benefit: "X", conditions: [c] }], now);
  for (const zero of ["A waiting period of 0 days applies.", "0-day waiting period applies.", "Zero waiting period applies.", "There is no 30 day waiting period.", "Not applicable: the waiting period applies."]) assert.equal(at(zero), null, zero);
  for (const w of ["nil", "none", "without", "waived", "waiver", "exempt", "n/a", "nor", "never", "does not", "doesn't", "not", "no"]) assert.equal(at(`The waiting period applies, ${w}.`), null, `negation word: ${w}`);
  for (const a of ["Waiting period will apply to illness.", "Excluded during the waiting period.", "Claims within the waiting period are excluded.", "Payable before the waiting period ends.", "The waiting period runs until January.", "The waiting period must be served.", "The waiting period has elapsed.", "On completion of the waiting period."]) assert.notEqual(at(a), null, a);
  assert.notEqual(at("30 days; subject to the waiting period."), null, "a figure beside an applying phrase");
  assert.notEqual(at("No waiting period applies to accidents. A waiting period applies to illness."), null, "each sentence judged alone");
  assert.notEqual(waitingNote({ startDate: "19/10/2026" }, [{ benefit: "A", conditions: ["No waiting period applies."] }, { benefit: "B", conditions: ["Subject to the waiting period."] }], now), null, "any row, not every row");
  assert.notEqual(waitingNote({ startDate: "27/11/2026" }, [row], now), null, "a cover that began today");
  assert.notEqual(waitingNote({ startDate: "27/11/2026" }, [row], new Date("2026-11-26T17:00:00Z")), null, "the Singapore day, not the UTC day, is today");
  assert.notEqual(waitingNote({ startDate: "19/10/2026" }, [{ benefit: "CI", conditions: ["Covers adults only.", "This benefit is subject to the waiting period as stated in Clause 8."] }], now), null, "one of several conditions");
  const card = read("components/benefit-table-coverage.tsx");
  assert.match(card, /waitingNote\(cover,rows\)\?<p className="muted cov-reading" data-testid="table-waiting">/);
  assert.match(card, /<Link className="text-link" href="\/chat">Ask a question<\/Link>/);
});

test("Documents: a slogan or sentence stored as the insurer is never shown as the insurer's name (Live tester 27 Nov)", () => {
  for (const name of ["Singlife", "AIA Singapore Private Limited", "Great Eastern Life Assurance Co. Ltd.", "Prudential Assurance Company Singapore (Pte) Limited", "  NTUC   Income  ", "Aviva Ltd (trading as Singlife with Aviva), Singapore Branch", "Income Insurance Limited (formerly NTUC Income Insurance Co-operative Limited)", "Prudential Assurance Company Singapore (Pte) Limited (Reg. No. 199902028N)", "Yahoo! Insurance", "Yahoo!", "Compañía Española de Seguros de Crédito a la Exportación", "The Hartford Steam Boiler Inspection and Insurance Company of Connecticut", "Mapfre Vida, S.A. de Seguros y Reaseguros sobre la Vida Humana", "Allianz Insurance Company of Singapore Pte. Ltd., Hong Kong Branch", "one two three four five six seven eight nine ten eleven twelve", "Great Eastern Life Assurance Co. Ltd.", "AIA Singapore Pte. Ltd.", "FWD Singapore Pte. Ltd. (Reg. No. 123)", "Mapfre Vida S.A. de Seguros", "Dr. Smith Mutual Life Inc.", "Zurich Insurance Group Ltd.", "St. Mary Mutual", "Allianz Life Insurance Malaysia Berhad.", "United India Insurance Company Limited.", "Sun Life Assurance Company of Canada.", "China Life Insurance (Group) Company Limited.", "Tokio Marine & Nichido Fire Insurance Co. Ltd. Singapore Branch.", "J. P. Morgan Assurance Limited", "A. M. Best Reinsurance Corp.", "R. J. Reynolds Mutual Insurance Group Inc.", "Mapfre S.A. Sucursal en España.", "AXA S.A.", "Dai-ichi Life Holdings, Inc.", "Manulife (Singapore) Pte. Ltd. Reg. No. 200504410C.", "St. James's Place Wealth Management", "Dr. Smith Ins. Co. Ltd.", "Natl. Life Ins. Co. of Vermont", "Mut. of Omaha Ins. Assn.", "Assn. Mutuelle Gen. d'Assurances", "Cia. Seguros Ltda.", "Allianz Seguros Cia. Ltda.", "Kansas City Life Ins. Co. Mut.", "Pacific Mut. Life Ins. Co.", "Intl. Gen. Ins. Co. Ltd.", "Fed. Kemper Life Assurance Company.", "Acme Pvt. Ltd.", "Acme Corp. Plc.", "Acme Sdn. Bhd.", "Acme LLC.", "Acme AG. Fin. Svcs.", "Acme Bros. Mfg. Mgmt. Inc."]) assert.ok(shownInsurer(name), `${name} is a name`);
  assert.equal(shownInsurer("  NTUC   Income  "), "NTUC Income");
  for (const slogan of ["Protecting what matters most to you!", "Why wait? Get covered today", "Plans for life; peace of mind", "We help you and your family live well, plan ahead and stay protected every day", "", "   ", null, undefined, 7, "N/A", "Not applicable", "Unknown", "undefined", "null", "-", "one two three four five six seven eight nine ten eleven twelve thirteen", "Better Protection. For All. For Life.", "Insurance you can trust. Always.", "Always there. For you.", "Protect what matters. Live well.",
    // A page line read as the insurer (TE2 round 46 #3).
    "Period of insurance: 1 June 2026 to 31 May 2027", "Policy No.: EX-44120", "Date of issue: 01/06/2026", "Valid from June 1, 2026", "Issued 2026-06-01", "Effective date: 1st Jan 2026"]) assert.equal(shownInsurer(slogan), null, `${String(slogan)} is not a name`);
  for (const [file, re] of [["app/page.tsx", /shownInsurer\(doc\.insurer\)/], ["app/ledger/page.tsx", /shownInsurer\(l\.insurer\)/], ["app/ledger/page.tsx", /shownInsurer\(row\.insurer\)/], ["app/life-stages/page.tsx", /shownInsurer\(p\.insurer\)/], ["components/source-list.tsx", /shownInsurer\(doc\.insurer\)/], ["app/coverage/page.tsx", /shownInsurer\(x\.insurer\)/], ["app/records/page.tsx", /shownInsurer\(r\.insurer\)/], ["app/records/page.tsx", /shownInsurer\(item\.insurer\)/], ["app/schedule/page.tsx", /shownInsurer\(rows\[0\]\.insurer\)/]] as const) assert.match(read(file), re, `${file} shows the insurer through shownInsurer`);
  const base = { product_name: null, original_filename: "", document_role: "policy_wording", policy_number: null };
  assert.ok(!/matters most/.test(documentName({ ...base, insurer: "Protecting what matters most to you!" })), "a slogan never names the document");
  assert.match(documentName({ ...base, insurer: "Singlife" }), /^Singlife /);
  const page = read("app/policies/page.tsx");
  assert.match(page, /\[shownInsurer\(policy\.insurer\) \?\? \(policy\.document_role === "medical_bill" \? null : "Insurer not known yet"\),/);
  assert.match(page, /\(shownInsurer\(policy\.insurer\) \?\? documentName\(policy\)\)/);
  assert.match(page, /showValue\(shownInsurer\(d\.insurer\)\)/);
  assert.match(page, /cardKindLabel\(policy\.application_paper \? "Application" : readAsPolicyDocument\(policy\) \? "Policy document" : roleLabel\(policy\.document_role\), authorityLabel\(policy, !canManage\)\)[^\n]*\.filter\(Boolean\)\.join\(" · "\)/, "a card never says 'Policy wording · General wording'");
});

test("Coverage: a benefit's long clauses sit behind a control, never in the row's line (Live tester 27 Nov)", () => {
  const cov = read("components/benefit-table-coverage.tsx");
  assert.match(cov, /splitRowDetail\(row\)/);
  const css = read("app/globals.css");
  assert.match(css, /\.cov-long summary \{[^}]*cursor: pointer[^}]*var\(--brand-ink\)[^}]*min-height: 32px/);
  assert.match(css, /\.cov-long p \{ margin: var\(--sp-1\) 0 0;/);
  assert.match(cov, /<div className="b">\{b\.name\}<\/div>/);
  assert.match(cov, /split\.long\.length\?<details className="cov-long"/, "the control shows only when a row has long clauses, and always then");
  assert.match(cov, /const plural=\(n:number,one:string,many=one\+"s"\)=>`\$\{n\} \$\{n===1\?one:many\}`/);
  assert.match(cov, /<details className="cov-long" data-testid="table-long-conditions"><summary>\{plural\(split\.long\.length,"longer condition"\)\}<\/summary>\{split\.long\.map\(\(c,i\)=><p key=\{i\}>\{c\}<\/p>\)\}<\/details>/);
  assert.doesNotMatch(cov, /\browDetail\(/, "the page no longer joins every clause into the line");
  // A premium the page prints a first-year premium beside is said not to be what is charged that year, with the first-year figure only when the server read it (28 Nov: Coverage S$269.05 + S$201.80 vs Premiums S$376.68).
  // A premium the page prints a first-year premium beside is said not to be what is charged that year (28 Nov: Coverage S$269.05 + S$201.80 vs Premiums S$376.68). The card renders only firstYearNote's text, and the premium line uses the same figure helper.
  assert.match(cov, /\{firstYearNote\(cover\)\?<p className="muted cov-reading" data-testid="table-first-year">\{firstYearNote\(cover\)\}<\/p>:null\}/);
  assert.match(cov, /\$\{premiumFigure\(cover\.premium,premiumCode\)\}/);
  {
    // The text itself, with exact figures and currencies (TE #652: a swap of the first-year and later premium must fail).
    const base = { premium: 269.05, premiumNote: "the page prints a different premium for the first policy year", firstYearPremium: 376.68, currency: "SGD" as string | null };
    const tail = ", so the premium above is not what is charged in that year.", head = "The page also prints a different premium for the first policy year";
    assert.equal(firstYearNote(base), `${head} (S$376.68, for the policy as a whole)${tail}`, "the first-year figure, never the later premium, in the premium's currency, for the whole policy, with no frequency");
    assert.equal(firstYearNote({ ...base, premium: 201.8 }), `${head} (S$376.68, for the policy as a whole)${tail}`, "a rider card says the same whole-policy figure");
    assert.equal(firstYearNote({ ...base, currency: "USD" }), `${head} (US$376.68, for the policy as a whole)${tail}`);
    assert.equal(firstYearNote({ ...base, currency: "SGD", premiumCurrency: "MYR" }), `${head} (MYR 376.68, for the policy as a whole)${tail}`, "the premium's own currency wins over the cover's");
    assert.equal(firstYearNote({ ...base, currency: "SGD", premiumCurrency: null }), `${head} (376.68 (currency not stated), for the policy as a whole)${tail}`, "no currency is said, never a bare $");
    assert.equal(firstYearNote({ ...base, currency: null }), `${head} (376.68 (currency not stated), for the policy as a whole)${tail}`);
    assert.equal(firstYearNote({ ...base, firstYearPremium: null }), `${head}${tail}`, "no figure unless the server read one");
    assert.equal(firstYearNote({ ...base, firstYearPremium: undefined }), `${head}${tail}`);
    assert.equal(firstYearNote({ ...base, premium: null }), null, "no premium on the card, no note");
    assert.equal(firstYearNote({ ...base, premiumNote: null }), null, "the page prints no first-year premium, no note");
    assert.equal(firstYearNote({ ...base, premiumNote: "" }), null);
    assert.equal(premiumFigure(269.05, "SGD"), "S$269.05");
    assert.equal(premiumFigure(80, null), "80 (currency not stated)");
    assert.equal(premiumFigure(80, undefined), "80 (currency not stated)");
  }
});

test("Documents: a long reading never promises a minute, keeps checking for an hour, and says it is still working", () => {
  const page = read("app/policies/page.tsx");
  assert.doesNotMatch(page, /usually takes under a minute|after ten minutes/i);
  assert.match(page, /elapsed > POLL_LIMIT_MS\) \{ setPollingPaused\(true\)/);
  // A first-timer sees the supported file types and size limit.
  assert.match(page, /PDF, DOCX or image · \{MAX_UPLOAD_LABEL\} max/);
  // The default "Who is this for?" choice posts no person and says so in words short enough for a phone.
  assert.match(page, /<option value="">Not sure: match by name<\/option>/);
  // The note shows only before a file is chosen, never while uploading or after a result (it would sit beside "Uploaded").
  assert.match(page, /\{!file && !busy && !status \? <small className="field-note" data-testid="upload-next-note">Reading continues in the background\.<\/small>/);
  // The Details panel uses plain words, not the internal ones (Live tester, 27 Nov).
  assert.match(page, /plainAuthority\(d\.authorityLabel, !canManage\)/);
  assert.match(page, /<b>Cover this document shows<\/b>/);
  assert.match(page, / · confirmed against the page<\/small>/);
  assert.match(page, / · amount not yet confirmed against the page<\/small>/);
  assert.doesNotMatch(page, /source-verified|Cover this document confirms/);
  // A new household is told it can start with one person (Live tester, 27 Nov).
  // One date style in a chat answer: the base's printed date is written like the neighbouring "As printed 6 Oct 2022", never "06/10/2022" (Live tester, 27 Nov).
  const verify = read("lib/simple-chat/verify.ts");
  assert.match(verify, /, as of \$\{printedDay\(c\.base\.asOf\)\}/);
  assert.equal(printedDay("2022-10-06"), "6 Oct 2022");
  assert.equal(printedDay("2022-02-31"), "31/02/2022", "a day the calendar lacks keeps the document's digits, never rolls to another date");
  assert.equal(printedDay("2024-02-29"), "29 Feb 2024");
  assert.equal(printedDay("garbage"), "garbage");
  for (const [iso, digits] of [["2022-13-06", "06/13/2022"], ["2022-10-00", "00/10/2022"], ["2022-12-32", "32/12/2022"], ["2022-00-10", "10/00/2022"]]) assert.equal(printedDay(iso), digits, `${iso} never throws and keeps the digits`);
  assert.match(verify, /!Number\.isNaN\(t\.getTime\(\)\)/);
  assert.equal(printedDay("2022-09-06"), "6 Sep 2022", "September is Sep, as the answer card's chip writes it, on every Node/ICU");
  ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"].forEach((m, i) => assert.equal(printedDay(`2022-${String(i + 1).padStart(2, "0")}-06`), `6 ${m} 2022`, `month ${i + 1} is ${m}`));
  assert.match(verify, /: iso\.split\("-"\)\.reverse\(\)\.join\("\/"\);/);
  const family = read("app/family/page.tsx");
  // Help on the two required fields, and the spouse option names partners; both stay required (DC 17 Nov rule).
  assert.match(family, /Used to work out which age limits apply\./);
  assert.doesNotMatch(family, /Used only for/); // the date also drives the card's age, life stages, chat sums and the export
  assert.equal((family.match(/If they have no other name, use their full name again\./g) ?? []).length, 2, "add and edit forms");
  assert.equal((family.match(/Used to work out which age limits apply\./g) ?? []).length, 2, "add and edit forms");
  assert.match(family, /newShows\("dob"\) \? "fm-new-dob-error fm-new-dob-note" : "fm-new-dob-note"/);
  assert.match(family, /newShows\("preferred"\) \? "fm-new-preferred-error fm-new-preferred-note" : "fm-new-preferred-note"/);
  assert.match(family, /id="fm-new-dob-note"/);
  assert.match(family, /id="fm-new-preferred-note"/);
  assert.match(family, /RELATIONSHIPS\.map\(\(r\) => <option key=\{r\} value=\{r\}>\{relationshipLabel\(r\)\}/);
  assert.match(family, /\["dob", !dob\], \["sex", sexField && !sex\], \["preferred", !preferred\.trim\(\)\]/);
  assert.match(family, /If they have no other name, use their full name again\./);
  assert.match(read("lib/family/relationship-label.ts"), /r === "spouse" \? "Spouse or partner"/);
  assert.match(family, /id="fm-new-dob" type="date"[^\n]*? required /);
  assert.match(family, /id="fm-new-preferred"[^\n]*? required /);
  assert.match(family, /\{family\.length \? <h3>Add a family member<\/h3> : loaded && listKnown \? <p className="field-note" data-testid="family-start-note">Start with yourself\. One person is enough to upload your first document, and you can add the rest of your family any time\.<\/p> : null\}/);
  // The note needs a real list: set from Array.isArray, after the fetch, and never before it (TE, #640).
  assert.match(family, /setListKnown\(Array\.isArray\(data\.family\)\);\s*setLoaded\(true\);/);
  assert.equal((family.match(/setLoaded\(true\)/g) ?? []).length, 1);
  assert.equal((family.match(/setListKnown\(/g) ?? []).length, 1);
  assert.ok(family.indexOf("await fetch(\"/api/family\")") < family.indexOf("setListKnown("), "the list flag is set only after the fetch");
  assert.match(family, /<section id="add-family" className="profile-add-panel"[^>]*>(?:(?!<\/section>)[\s\S])*data-testid="family-start-note"/, "the note sits in the owner's add panel");
  assert.match(page, /waitedMinutes >= LONG_WAIT_MINUTES \? "Still working\./);
  assert.match(page, /\}, \[activeCount, pollingPaused\]\);/);
  // An answer that is not the list changes nothing on screen, and only a check the person can see says so.
  assert.match(page, /if \(!Array\.isArray\(p\?\.policies\)\) \{ if \(!polling\) setLoadFailed\(true\); return false; \}/);
  assert.ok(page.indexOf("if (!Array.isArray(p?.policies))") < page.indexOf("setPolicies(p.policies)"), "checked before the list is replaced");
  assert.match(page, /document\.hidden \? Promise\.resolve\(true\) : refresh\(true\)\.catch\(\(\) => false\)/);
  assert.match(page, /refresh\(true\)\.catch\(\(\) => false\); \}\}>Check again/);
  assert.match(page, /pollingPaused && \[\.\.\.now\]\.some\(\(id\) => !lastActive\.current\.has\(id\)\)\) \{ pollingSince\.current = Date\.now\(\); setPollingPaused\(false\)/);
  assert.match(page, /pollDelay\(elapsed, misses\)/);
  assert.equal((page.match(/readingWaitCopy\(policy\.processing_stage, waitedMinutes\)/g) ?? []).length, 3);
});

test("Coverage: the same group card under a second person folds only its benefit list, never a different card (Live tester 28 Nov)", () => {
  const rows = [{ benefit: "Death", pays: "S$1,000,000" }, { benefit: "Advance Payment Benefit", pays: "Up to S$400,000" }];
  const cover = (personId: string, extra: Record<string, unknown> = {}) => ({ personId, coverKey: "gtl", sumInsured: 1000000, premium: null, ...extra });
  const people = [
    { id: "a", name: "Ana", covers: [cover("a"), cover("a", { coverKey: "pa" })] },
    { id: "b", name: "Ben", covers: [cover("b"), cover("b", { sumInsured: 500000 }), cover("b", { coverKey: "pa" })] },
  ];
  const rowsOf = (_p: { id: string }, c: { personId: string; [k: string]: unknown }) => (c.coverKey === "pa" ? [...rows, { benefit: "Hospital", pays: "S$200 a day" }] : rows);
  const out = repeatedCards(people, rowsOf);
  assert.equal(out.get("a:0"), null);
  assert.equal(out.get("b:0"), "Ana");
  assert.equal(out.get("b:1"), null, "a different sum is never folded");
  assert.equal(out.get("b:2"), "Ana", "the same second card folds to the first copy");
  const differs = repeatedCards(people, (p, c) => (p.id === "b" && c.coverKey === "gtl" ? [...rows, { benefit: "Extra", pays: "S$1" }] : rows));
  assert.equal(differs.get("b:0"), null, "one different row means the card is shown in full");
  assert.equal(cardSignature(cover("a"), []), null, "an empty card is never folded");
  const same = repeatedCards([{ id: "a", name: "Sam", covers: [cover("a")] }, { id: "b", name: "Sam", covers: [cover("b")] }], () => rows);
  assert.equal(same.get("b:0"), null, "two people with one name are never folded");
  // Real assembled data carries whose it is on the cover and on every row (TE #655): those fields never keep a copy apart.
  const real = (id: string, name: string, over: Record<string, unknown> = {}) => ({ personId: id, person: name, coverKey: "gtl", sumInsured: 1000000, premium: 120, source: { documentId: "d", page: 4, excerpt: id === "a" ? "ANA TAN S1234567A S$1,000,000" : "BEN LEE S7654321B S$1,000,000" }, quote: id === "a" ? "ANA TAN" : "BEN LEE", life: { household: id === "a" ? "self" : "spouse", householdBirth: id === "a" ? "1980-01-01" : null }, ...over });
  const realRows = (id: string, name: string, pays = "S$1,000,000", benefit = "Death", page = 4) => [
    { personId: id, person: name, benefit, pays, figure: 1000000, conditions: null, source: { documentId: "d", page }, baseSource: { documentId: "d", page: 1, excerpt: `${name} masked` } },
    { personId: id, person: name, benefit: "Advance Payment Benefit", pays: "Up to S$400,000", figure: 400000, conditions: null, source: { documentId: "d", page: 5 } },
  ];
  const pair = (rowsB: unknown[], coverB = real("b", "BEN LEE")) => repeatedCards(
    [{ id: "a", name: "Ana", covers: [real("a", "ANA TAN")] }, { id: "b", name: "Ben", covers: [coverB] }],
    (p) => (p.id === "a" ? realRows("a", "ANA TAN") : rowsB));
  assert.equal(pair(realRows("b", "BEN LEE")).get("b:0"), "Ana", "different ids, printed names and household facts still fold");
  assert.equal(pair(realRows("b", "BEN LEE", "S$1,000,000", "Death", 5)).get("b:0"), null, "a different page is shown in full even when the quoted line also differs");
  assert.equal(pair(realRows("b", "BEN LEE", "S$900,000")).get("b:0"), null, "the same number of rows with a different amount is shown in full");
  assert.equal(pair(realRows("b", "BEN LEE", "S$1,000,000", "death")).get("b:0"), null, "a different letter case is shown in full");
  assert.equal(pair(realRows("b", "BEN LEE", "S$1,000,000", "Death", 6)).get("b:0"), null, "a different page is shown in full");
  assert.equal(pair(realRows("b", "BEN LEE").reverse()).get("b:0"), null, "the same rows in another order are shown in full");
  assert.equal(pair(realRows("b", "BEN LEE"), real("b", "BEN LEE", { sumInsured: 500000 })).get("b:0"), null, "a different sum is shown in full");
  assert.equal(pair(realRows("b", "BEN LEE"), real("b", "BEN LEE", { premium: 99 })).get("b:0"), null, "a different premium is shown in full");
  assert.equal(pair(realRows("b", "BEN LEE"), real("b", "BEN LEE", { source: { documentId: "d", page: 6 } })).get("b:0"), null, "a different cover page is shown in full");
  assert.equal(pair(realRows("b", "BEN LEE").slice(0, 1)).get("b:0"), null, "a row fewer is shown in full");
  assert.equal(pair(realRows("b", " BEN LEE", " S$1,000,000")).get("b:0"), null, "whitespace in an amount is shown in full");
  // Every field a card or row carries, changed one at a time, keeps the copy open: only whose-it-is fields may differ (TE #656).
  const fullRow = (id: string, name: string) => ({ ...realRows(id, name)[0], section: "Life", column: "Sum", figureText: "S$1,000,000", fromDay: 1, maxDays: 30, qualifier: "per event", percent: 100, percentOf: "sum insured", base: 1000000, baseCorrected: false, combinedLimit: null, coverEnded: false, childLimit: 100000, confirmation: "confirmed", why: "worked out", document: "Certificate", currency: "SGD", linkWhy: "same wording", capSource: { documentId: "d", page: 4 } });
  const fullCover = (id: string, name: string) => real(id, name, { document: "Certificate", currency: "SGD", startDate: "2022-10-06", endDate: "2027-10-05", plan: "Plan A", policyNumber: "G007500", premiumFrequency: "yearly", confirmation: "confirmed", ended: false });
  const base = (cover: Record<string, unknown>, row: Record<string, unknown>) => repeatedCards(
    [{ id: "a", name: "Ana", covers: [fullCover("a", "ANA TAN")] }, { id: "b", name: "Ben", covers: [cover as { personId: string }] }],
    (p) => (p.id === "a" ? [fullRow("a", "ANA TAN")] : [row])).get("b:0");
  assert.equal(base(fullCover("b", "BEN LEE"), fullRow("b", "BEN LEE")), "Ana", "the full-shaped pair folds");
  const changed: Record<string, unknown> = { figure: 2, figureText: "S$2", fromDay: 2, maxDays: 31, qualifier: "per year", percent: 50, percentOf: "other", base: 2, baseCorrected: true, combinedLimit: 5, coverEnded: true, childLimit: 5, confirmation: "unconfirmed", why: "other", document: "Other", currency: "USD", linkWhy: "other", conditions: "waiting period", section: "Other", column: "Other", capSource: { documentId: "d", page: 9 } };
  for (const [key, value] of Object.entries(changed)) {
    assert.equal(base(fullCover("b", "BEN LEE"), { ...fullRow("b", "BEN LEE"), [key]: value }), null, `a different row ${key} is shown in full`);
  }
  for (const [key, value] of Object.entries({ document: "Other", currency: "USD", startDate: "2023-01-01", endDate: "2030-01-01", plan: "Plan B", policyNumber: "X1", premiumFrequency: "monthly", confirmation: "unconfirmed", ended: true, coverKey: "other" })) {
    assert.equal(base({ ...fullCover("b", "BEN LEE"), [key]: value }, fullRow("b", "BEN LEE")), null, `a different cover ${key} is shown in full`);
  }
  assert.equal(base(fullCover("b", "BEN LEE"), { ...fullRow("b", "BEN LEE"), person: "SOMEONE ELSE", personId: "z", quote: "x", baseSource: { documentId: "d", page: 1, excerpt: "y" } }), "Ana", "only whose-it-is fields and quoted lines may differ");
  const src = read("components/benefit-table-coverage.tsx");
  assert.match(src, /sameAs&&!restated\?<details className="cov-repeat" data-testid="table-repeat">/);
  assert.match(src, /repeatedCards\(listed,\(p,c\)=>rowsForCover\(c as Cover,\(listed\.find\(x=>x\.id===p\.id\) as Person\)\.covers,\(listed\.find\(x=>x\.id===p\.id\) as Person\)\.rows\)\.rows\)/, "the rows compared are the rows each card shows");
  assert.match(src, /const card=\(ci:number\)=>\{const c=person\.covers\[ci\];/, "each card is looked up by its own index, so its repeat key is unchanged");
  assert.match(src, /sameAs=\{repeats\.get\(`\$\{person\.id\}:\$\{ci\}`\)\}/, "each card looks up its own person and place");
  assert.match(src, /\{sameAs&&!restated\?<details className="cov-repeat" data-testid="table-repeat"><summary>Same \{plural\(rows\.length,"benefit"\)\} as in \{sameAs\}&rsquo;s card above\. Open to see \{rows\.length===1\?"it":"them"\} here\.<\/summary>\{list\}<\/details>:list\}/);
  assert.match(read("app/globals.css"), /\.cov-repeat summary,\n\.schedule-more summary,\n\.schedule-held summary \{[^}]*min-height: 44px/, "the summary is a 44px target");
  assert.match(src, /<header className="cov-cover-head">[\s\S]*?<\/header>[\s\S]*?\{sameAs&&!restated\?/, "the header stays outside the fold");
});

test("Documents: a long library folds the documents after the first eight, and one that needs attention or is linked to is never behind the fold (Live tester 28 Nov)", () => {
  const page = read("app/policies/page.tsx");
  assert.match(page, /const DOCUMENTS_SHOWN_FIRST = 8;/);
  assert.match(page, /function foldable\(policy: Policy, family: Member\[\], notFamily: string\[\], planChoice: boolean, benefitState: boolean\) \{/);
  assert.doesNotMatch(page, /needsAttention/);
  // The glue from a card to canFold: every fact is wired, none dropped (TE #657 MED 3).
  const glue = page.slice(page.indexOf("function foldable("), page.indexOf("const isQuarantineHeld"));
  for (const wired of [
    "busy: isProcessing(policy) || isQuarantineHeld(policy) || isScanRejected(policy),",
    'notReadyLabel: documentReadLabel(policy).tone !== "ready",',
    "needsReview: !!policy.needs_review,",
    'ready: policy.processing_status === "ready",',
    "hasProcessingError: !!policy.processing_error,",
    "asksWho: asksTheOwner(policy, family, notFamily),",
    'const covered = policy.linked_people.filter((p) => p.source !== "scheme_reference_match");',
    "coveredCount: covered.length,",
    "const referenceLinkCount = policy.linked_people.length - covered.length;",
    "planMissing: coversPlanPrompt({ tierOptions: policy.tier_options ?? [], covered, planChoice }).planMissing,",
    "    benefitState,\n",
  ]) assert.ok(glue.includes(wired), `foldable() must wire: ${wired}`);
  // A card the household has acted on keeps its place, so answering on it never moves it mid-edit.
  assert.match(page, /onClickCapture=\{\(\) => pinCard\(policy\.id\)\} onChangeCapture=\{\(\) => pinCard\(policy\.id\)\}/);
  assert.match(page, /if \(!cardPlace\.current\.has\(id\)\) cardPlace\.current\.set\(id, foldedNow\.current\.has\(id\) \? "rest" : "first"\);/);
  assert.match(page, /for \(const id of leftTheFold\(first, \(p\) => p\.id, \(id\) => cardPlace\.current\.get\(id\)\)\) \{ cardPlace\.current\.set\(id, "first"\); movedCard\.current = id; \}/, "a card that must now be seen leaves the fold and is scrolled to");
  assert.match(page, /foldedNow\.current = new Set\(rest\.map\(\(p\) => p\.id\)\);/);
  assert.match(page, /splitAfter\(shown, DOCUMENTS_SHOWN_FIRST, \(p\) => !foldable\(p, family, notFamily, planChoice, !!benefitReading\[p\.id\]\), \(p\) => cardPlace\.current\.get\(p\.id\)\)/, "a card that asks anything stays; opening details or deleting never moves a card");
  assert.doesNotMatch(page, /detailsId === p\.id \|\| deletingId === p\.id/);
  assert.match(page, /function asksTheOwner\(policy: Policy, family: Member\[\], notFamily: string\[\]\) \{\n  if \(policy\.detected_people\.some\(\(p\) => !p\.matchedFamilyMemberId && !notFamily\.includes\(`\$\{policy\.id\}:\$\{p\.name\}`\)\)\) return true;/);
  assert.match(page, /matchedByPart\(m\.display_name, p\.name\); \}\)\) return true;\n  return !!uploadOverrideLine\(/);
  assert.match(page, /\{first\.map\(card\)\}\{rest\.length > 0 && <details className="documents-more" data-testid="documents-more"><summary>\{rest\.length === 1 \? "1 more document" : `\$\{rest\.length\} more documents`\}<\/summary><div className="document-list rows">\{rest\.map\(card\)\}<\/div><\/details>\}/);
  assert.doesNotMatch(page, /\{shown\.map\(\(policy\)/, "every card renders through first or rest");
  // A link to #doc-<id> (chat source, Home, a folder) opens the fold that holds the card before it scrolls there.
  assert.match(page, /card\.closest\("details\.documents-more"\)[\s\S]*?more\.open = true;[\s\S]*?card\.scrollIntoView\(\{ block: "center" \}\);/);
  assert.match(page, /addEventListener\("hashchange", onHash\)/);
  assert.match(read("app/globals.css"), /\.documents-more summary,\n\.cov-repeat summary,\n\.schedule-more summary,\n\.schedule-held summary \{[^}]*min-height: 44px/);
});

test("Documents fold: only a card with nothing to answer folds (canFold)", () => {
  const ok = { busy: false, notReadyLabel: false, needsReview: false, ready: true, hasProcessingError: false, asksWho: false, coveredCount: 1, referenceLinkCount: 0, planMissing: false, benefitState: false };
  assert.equal(canFold(ok), true, "a read, placed, settled document folds");
  assert.equal(canFold({ ...ok, coveredCount: 0, referenceLinkCount: 2 }), true, "a reference document used as wording folds");
  assert.equal(canFold({ ...ok, coveredCount: 0, referenceLinkCount: 0 }), false, "used for nobody never folds, whatever else is settled");
  assert.equal(canFold({ ...ok, coveredCount: 0 }), false, "applies to nobody yet asks");
  assert.equal(canFold({ ...ok, planMissing: true }), false, "plan not chosen asks");
  assert.equal(canFold({ ...ok, benefitState: true }), false, "benefits reading failed, backed off or running stays in view");
  assert.equal(canFold({ ...ok, asksWho: true }), false, "unmatched, by-part or overridden names ask");
  for (const k of ["busy", "notReadyLabel", "needsReview", "hasProcessingError"] as const) assert.equal(canFold({ ...ok, [k]: true }), false, k);
  assert.equal(canFold({ ...ok, ready: false }), false, "not ready never folds");
});

test("splitAfter: a first pin always holds; a rest pin yields to keep", () => {
  const rows = [1, 2, 3, 4, 5, 6];
  assert.deepEqual(splitAfter(rows, 2, (n) => n === 5, (n) => (n === 5 ? "rest" : n === 4 ? "first" : undefined)), { first: [1, 2, 4, 5], rest: [3, 6] });
  assert.deepEqual(splitAfter(rows, 2, () => false, () => undefined), splitAfter(rows, 2), "no pins is the plain split");
  const all = splitAfter(rows, 2, () => false, (n) => (n % 2 ? "first" : "rest"));
  assert.deepEqual([...all.first, ...all.rest].sort(), rows, "every row is in exactly one list");
});

test("leftTheFold: only open-list rows pinned to the fold move, in order", () => {
  const pins: Record<string, "first" | "rest"> = { a: "rest", b: "first", c: "rest" };
  assert.deepEqual(leftTheFold([{ id: "a" }, { id: "b" }, { id: "d" }], (r) => r.id, (id) => pins[id]), ["a"]);
  assert.deepEqual(leftTheFold([], (r: { id: string }) => r.id, (id) => pins[id]), []);
  assert.deepEqual(leftTheFold([{ id: "c" }, { id: "a" }], (r) => r.id, (id) => pins[id]), ["c", "a"]);
});
test("Documents: the Covers picker stays open when its card moves between lists", () => {
  const page = read("app/policies/page.tsx");
  assert.match(page, /const pickersOpen = new Set<string>\(\);/);
  assert.match(page, /useState\(\(\) => pickersOpen\.has\(policy\.id\)\)/);
  assert.match(page, /if \(value\) pickersOpen\.add\(policy\.id\); else pickersOpen\.delete\(policy\.id\);/);
});

test("Coverage: a run of three or more riders sits behind one control; fewer stay as cards (Live tester 28 Nov)", () => {
  const rider = (n: string) => n.startsWith("r");
  const segs = (xs: string[]) => groupRiders(xs, rider);
  assert.deepEqual(segs(["base", "r1", "r2", "r3", "r4"]), [{ riders: false, indexes: [0] }, { riders: true, indexes: [1, 2, 3, 4] }]);
  assert.deepEqual(segs(["base", "r1", "r2", "b2", "r3"]), [0, 1, 2, 3, 4].map((i) => ({ riders: false, indexes: [i] })), "short runs stay cards");
  assert.deepEqual(segs(["r1", "r2", "r3"]), [{ riders: true, indexes: [0, 1, 2] }], "a run at the start groups");
  assert.deepEqual(segs([]), []);
  const xs = ["a", "r1", "r2", "r3", "b", "r4", "r5", "r6", "r7", "c"], all = segs(xs).flatMap((s) => s.indexes);
  assert.deepEqual(all, xs.map((_, i) => i), "every cover is in exactly one segment, in order");
  const src = read("components/benefit-table-coverage.tsx");
  assert.match(src, /groupRiders\(person\.covers,c=>\{if\(!c\.riderOf\|\|c\.notInForce\)return false;const shown=rowsForCover\(c,person\.covers,person\.rows\);return askless\(shown\.rows,shown\.listedWith,!!waitingNote\(c,shown\.rows\)\|\|\(c\.sumInsured==null&&noSumText\(c\)\.includes\("not checked"\)\)\);\}\)/, "a rider that asks for its wording, or that its schedule marks as not in force, is never behind the control");
  assert.match(src, /const riderName=\(c:\{product:string;cover:string;plan:string\|null;riderOf\?:string\|null\}\)=>c\.cover&&c\.cover!==c\.product\?c\.cover:coverName\(c\);/, "the control names each rider by its own cover, not the shared product title (live, 28 Nov)");
  assert.match(src, /key=\{"riders"\+seg\.indexes\[0\]\}/, "the group key is its first cover");
  assert.match(src, /<details className="cov-riders" data-testid="table-riders"[^>]*><summary>\{ridersLabel\(seg\.indexes\.map\(i=>riderName\(person\.covers\[i\]\)\),seg\.indexes\.length\)\}<\/summary>\{seg\.indexes\.map\(card\)\}<\/details>/);
  assert.match(read("app/globals.css"), /\.cov-riders summary,\n\.documents-more summary,/, "the summary is a 44px target");
});

test("ridersLabel names the first few riders so the control says what is inside", () => {
  assert.equal(ridersLabel(["Early CI", "Waiver", "Hospital cash", "TPD"], 4), "4 riders: Early CI, Waiver, Hospital cash and 1 more");
  assert.equal(ridersLabel(["A", "B", "C"], 3), "3 riders: A, B, C");
  assert.equal(ridersLabel(["", "  "], 2), "2 riders", "no name, no list");
  assert.equal(ridersLabel(["Waiver", "waiver", "TPD"], 3), "3 riders: Waiver, TPD", "a repeated name is said once");
  assert.equal(ridersLabel(["Only"], 1), "1 rider: Only");
});

test("askless: a rider that asks the household for its wording stays a card", () => {
  assert.equal(askless([], null), false, "no benefits yet asks");
  assert.equal(askless([], { cover: "Base" }), true, "its rows are listed with another cover: nothing to ask");
  assert.equal(askless([{ coverLine: true }, { coverLine: true }], null), false, "only its schedule line asks for the wording");
  assert.equal(askless([{ coverLine: true }, {}], null), true, "a real benefit row");
  assert.equal(askless([{}], null), true);
  assert.equal(askless([{}], null, true), false, "a notice (waiting period, figure not checked) keeps it in view");
  assert.equal(askless([], { cover: "Base" }, true), false);
  assert.equal(askless([{ coverLine: true }], { cover: "Base" }), true);
});

test("Coverage riders: the unchecked-sum marker still reads as \"not checked\", which keeps a rider in view", () => {
  assert.ok(noSumText({ cover: "Rider", source: { excerpt: "Sum [amount not checked]" } }).includes("not checked"), "if this copy is reworded, update the notice test in benefit-table-coverage.tsx");
  assert.ok(!noSumText({ cover: "Rider", source: { excerpt: "Sum Assured" } }).includes("not checked"));
});

test("People: a person's name link says where it goes (\"See cover\"), not a bare arrow", () => {
  const family = read("app/family/page.tsx");
  assert.match(family, /data-testid="family-see-cover" aria-label=\{`See cover for \$\{[^`]+\}`\}>/);
  assert.match(family, /<span className="profile-name-go" aria-hidden="true">See cover →<\/span><\/a>/);
  assert.match(read("app/globals.css"), /\n\.profile-summary \.profile-name-go \{[^}]*white-space: nowrap; flex: none; \}/);
  assert.match(read("app/globals.css"), /\n\.profile-summary \.profile-name-go \{ color: var\(--muted\);/);
  assert.match(read("app/globals.css"), /\n\.profile-summary a\.profile-name \{ flex-wrap: wrap; row-gap: 0; max-width: 100%; overflow-wrap: anywhere; \}/);
});

test("Household download: the page says how long the copy can be downloaded, as the server keeps it, never \"once\"", () => {
  const panel = read("app/household/export-panel.tsx");
  // The download route serves a ready copy until it expires; it is not single-use, so the page must not say "once".
  assert.ok(!/can be downloaded once/.test(panel));
  const hours = panel.match(/Once it is ready, you can download it for (\d+) hours\.<\/p>/)?.[1];
  assert.ok(hours, "the page says how many hours");
  const ttl = read("lib/household/export-store.ts").match(/export const HOUSEHOLD_EXPORT_TTL_MS = (\d+) \* 60 \* 60 \* 1000;/)?.[1];
  assert.equal(hours, ttl, "the hours on the page are the hours the server keeps the copy");
  // A failed copy says what to press next.
  assert.match(panel, /failed: "The download could not be prepared\. Nothing was changed\. Press Prepare my download to try again\.",/);
  assert.match(panel, />\{busy \? "Preparing…" : "Prepare my download"\}<\/button>/);
});

test("Document details: each label sits above its value (a definition list the styles match), never run together", () => {
  // The grid's styles are written for dt and dd. Built from label and span they matched nothing, and the page read
  // "InsurerSingapore Life Ltd" (live check, 13 Dec).
  const css = read("app/globals.css");
  assert.match(css, /\n\.detail-grid dt \{[^}]*color: var\(--muted\);[^}]*\}/);
  assert.match(css, /\n\.detail-grid dd \{[^}]*overflow-wrap: anywhere;[^}]*\}/);
  for (const file of ["app/policies/page.tsx", "app/operator/documents/page.tsx"]) {
    const page = read(file);
    const grids = page.match(/<(\w+) className="detail-grid">/g) ?? [];
    assert.equal(grids.length, 1, file);
    assert.equal(grids[0], '<dl className="detail-grid">', file);
    const body = page.slice(page.indexOf('<dl className="detail-grid">'), page.indexOf("</dl>"));
    const rows = body.split("\n").slice(1).map((l) => l.trim()).filter(Boolean);
    assert.ok(rows.length >= 6, file);
    for (const row of rows) assert.match(row, /^<div><dt>[^<]+<\/dt><dd[^>]*>.*<\/dd><\/div>$/, `${file}: ${row.slice(0, 60)}`);
    assert.ok(!/<label>/.test(body), `${file}: a label with no field`);
  }
});

test("Coverage: each person's 'Something wrong? Tell us' button says whose cover to a screen reader, not only on screen (TE2 #931)", () => {
  const src = read("components/benefit-table-coverage.tsx");
  assert.match(src, /<TellUs about=\{\{personId:person\.id\}\} name=\{person\.name\}/);
  assert.match(readFileSync("components/tell-us.tsx", "utf8"), />Something wrong<span className="sr-only"> \{"documentId" in about \? "in" : "for"\} \{name\}<\/span>\? Tell us<\/button>/);
});
test("Ask: an answer that waits on a fact says so at its top and jumps to the question, which stays below, once", () => {
  const chat = read("app/chat/page.tsx");
  // The line: only on the answer the household can still answer, only when something sits between it and the question.
  assert.match(chat, /\{message\.role==="assistant"&&message\.answer\?\.questions\.length&&!message\.answer\.invalidated&&index===messages\.length-1&&\(showsCards\(message\.answer\)\|\|uniqueSteps\(message\.answer\.nextSteps\)\.length\|\|message\.answer\.insurerContacts\?\.some\(c=>c\.items\?\.length\)\)\?<FactQuestionPointer target=\{factQuestionId\(message\.id\?\?String\(index\),message\.answer\.questions\[0\]\.id\)\}\/>:null\}/);
  assert.match(chat, />One more fact can change this answer\. <a className="text-link" href=\{`#\$\{target\}`\} onClick=\{go\}>Answer the question below <span aria-hidden="true">↓<\/span><\/a><\/p>/);
  // It points at the real card: the same id function on both ends, and the card keeps its place after the steps.
  assert.match(chat, /<div className="fact-question" key=\{q\.id\} id=\{factQuestionId\(message\.id\?\?String\(index\),q\.id\)\}>/);
  assert.equal((chat.match(/questions\.map\(q=><div className="fact-question"/g) ?? []).length, 1, "a turn's question card is drawn once");
  assert.ok(chat.indexOf("<FactQuestionPointer target=") < chat.indexOf('<div className="fact-question" key='), "the line comes first");
  assert.ok(chat.indexOf("dj-live-3") < chat.indexOf('<div className="fact-question" key='), "steps still come before the card");
  // The jump respects reduced motion and moves focus to the first answer control without a second scroll.
  assert.match(chat, /const still = window\.matchMedia\?\.\("\(prefers-reduced-motion: reduce\)"\)\.matches;\n\s*card\.scrollIntoView\(\{ block: "center", behavior: still \? "auto" : "smooth" \}\);/);
  // A typed fact's field wins over the "Not sure" button that comes before it.
  assert.match(chat, /\(card\.querySelector<HTMLElement>\("input:not\(:disabled\), textarea:not\(:disabled\)"\) \?\? card\.querySelector<HTMLElement>\("button:not\(:disabled\)"\)\)\?\.focus\(\{ preventScroll: true \}\);/);
  assert.match(read("app/globals.css"), /\n\.fact-question-pointer \{ margin: 0 0 var\(--sp-2\); font-size: var\(--fs-sm\); color: var\(--ink-2\); \}/);
});

console.log(`V1.1 customer-screen regressions: ${passed} passed${process.exitCode ? ", some FAILED" : ""}.`);
