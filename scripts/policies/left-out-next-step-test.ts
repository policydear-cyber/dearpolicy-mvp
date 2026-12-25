/** Payments: when a person's total leaves a premium out, the page says once what the household can do about it (Live
 * tester 12 Dec: the notes named what was left out and gave no next step). It is said only to the household owner (a
 * member cannot upload), and only when the server says an upload could get a premium counted: never for a premium left
 * out on purpose so it is not counted twice, two documents that disagree, a short one-off period, or a record with no
 * currency. Pure: no database.
 *   node --import tsx scripts/policies/left-out-next-step-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applicationPremiumLine } from "../../lib/format/read-no-dates";
import { asksToUpload, receiptsCanHelp, uploadCanHelp, type LeftOutWhy } from "../../lib/policies/left-out-upload";
import { readingPremiumLine, stillReadingUpload, stillReadingUploadsLine } from "../../lib/documents/still-reading-upload";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const page = readFileSync("app/records/page.tsx", "utf8");
const left = (...why: LeftOutWhy[]) => why.map((w) => ({ why: w }));

test("an upload can help when no premium could be confirmed, the frequency is unclear, or the document is old or unread", () => {
  assert.equal(uploadCanHelp(1, 0, []), true);
  assert.equal(uploadCanHelp(0, 1, []), true);
  // A premium its certificate says the employer pays: no document to upload (TE2 round 36 #2).
  assert.equal(uploadCanHelp(0, 0, [{ why: "employer_paid" }]), false);
  for (const why of ["not_current", "unclear", "unread", "unread_old"] as const) assert.equal(uploadCanHelp(0, 0, left(why)), true, why);
});
test("an upload cannot help when nothing is left out, or only for reasons a new document does not settle", () => {
  assert.equal(uploadCanHelp(0, 0, []), false);
  assert.equal(uploadCanHelp(0, 0, left("maybe_counted")), false);
  assert.equal(uploadCanHelp(0, 0, left("two_documents")), false);
  assert.equal(uploadCanHelp(0, 0, left("maybe_counted", "two_documents")), false);
  assert.equal(uploadCanHelp(0, 0, left("maybe_counted", "unread")), true);
});
test("a person's section asks for an upload only when nothing is on file or the upload can get the left-out premium counted (TE2, PR 1017)", () => {
  const none = { items: [], oneOff: [], countedElsewhere: [], missing: [], note: null, uploadCanHelp: false };
  assert.equal(asksToUpload(none), true, "nothing on file at all: ask");
  const lapsed = { ...none, note: "Not counted in the total: Junior Hospital Plan, its document prints that the policy lapsed.", uploadCanHelp: uploadCanHelp(0, 0, [{ why: "lapsed" }]) };
  assert.equal(asksToUpload(lapsed), false, "a lapsed plan's premium is on file: the note says why, no upload ask");
  for (const why of ["maybe_counted", "two_documents"] as LeftOutWhy[]) assert.equal(asksToUpload({ ...none, note: "Not counted.", uploadCanHelp: uploadCanHelp(0, 0, [{ why }]) }), false, why);
  for (const why of ["not_current", "unclear", "unread", "unread_old"] as LeftOutWhy[]) assert.equal(asksToUpload({ ...none, note: "Not counted.", uploadCanHelp: uploadCanHelp(0, 0, [{ why }]) }), true, why);
  assert.equal(asksToUpload({ ...lapsed, missing: ["Travel Plan"], uploadCanHelp: uploadCanHelp(1, 0, [{ why: "lapsed" }]) }), true, "a lapsed plan beside a cover with no premium printed: still ask");
  assert.equal(asksToUpload({ ...none, note: "Paid by the employer.", employerPaidOnly: true }), false);
  assert.equal(asksToUpload({ ...none, items: [{}] }), false, "something counted: no ask");
  assert.equal(asksToUpload({ ...none, oneOff: [{}] }), false);
  assert.equal(asksToUpload({ ...none, countedElsewhere: [{}] }), false, "counted under another person");
});
test("the empty payment-records card asks for a receipt only when someone pays a premium or a section asks for an upload (TE2 round 85 #4)", () => {
  const none = { items: [], oneOff: [], missing: [], note: null, uploadCanHelp: false };
  const employer = { ...none, note: "Paid by the employer.", employerPaidOnly: true };
  const own = { ...none, items: [{}] };
  assert.equal(receiptsCanHelp([{ premiums: employer }, { premiums: employer }]), false, "every premium paid by an employer: no receipt to upload");
  assert.equal(receiptsCanHelp([{ premiums: { ...none, note: "Counted under another plan.", uploadCanHelp: false } }]), false);
  assert.equal(receiptsCanHelp([{ premiums: employer }, { premiums: own }]), true, "someone pays their own premium");
  assert.equal(receiptsCanHelp([{ premiums: employer }, { premiums: none }]), true, "someone with nothing on file is asked to upload");
  assert.equal(receiptsCanHelp([{ premiums: { ...none, oneOff: [{}] } }]), true);
  assert.equal(receiptsCanHelp([]), false);
});
test("the server sets the flag from what it left out; a short period and a record with no currency never set it", () => {
  const summary = readFileSync("lib/policies/premium-summary.ts", "utf8"), counted = readFileSync("lib/policies/counted-premiums.ts", "utf8");
  assert.match(summary, /uploadCanHelp: uploadCanHelp\(missingOnPremiumPaper \? 0 : missing\.filter\(\(name\) => !missingWork\.has\(name\)\)\.length, unclear\.length, tableLeftOut\),\n    \.\.\.\(tableLeftOut\.length && tableLeftOut\.every\(\(x\) => x\.why === "employer_paid"\) && !missing\.length && !unclear\.length && !items\.length && !oneOff\.length \? \{ employerPaidOnly: true, \.\.\.\(note === tableNote \? \{ employerPaidLine: paidByOthersLine\(tableLeftOut\) \} : \{\}\) \} : \{\}\) \};/);
  assert.match(counted, /uploadCanHelp: summary\.uploadCanHelp === true,\n    \.\.\.\(summary\.employerPaidOnly \? \{ employerPaidOnly: true \} : \{\}\), \.\.\.\(summary\.employerPaidLine && !unstatedNote \? \{ employerPaidLine: summary\.employerPaidLine \} : \{\}\) \};/);
});
test("the next step is said once for the page, to the owner only, on the server's flag, and links to Documents", () => {
  assert.ok(page.includes('const role = useHouseholdRole(), isOwner = role === "owner";'));
  // Confirmed owner only: never while the role is loading or unknown.
  assert.match(readFileSync("components/household-role.tsx", "utf8"), /export function useIsHouseholdOwner\(\): boolean \{[\s\S]*?return role === "owner";\n\}/);
  assert.ok(page.includes('{isOwner&&!allEmpty&&people?.some((person)=>person.premiums?.uploadCanHelp===true&&!asksToUpload(person.premiums))&&<p className="note" data-testid="left-out-next-step">To have a premium that is left out counted, upload a document that prints its amount and how often it is paid, such as the latest renewal notice or receipt, on <Link href="/policies" className="text-link">Documents</Link>.</p>}'));
  assert.equal(page.split('data-testid="left-out-next-step"').length - 1, 1);
  // Never keyed on the words of a note, which also appear in notes an upload cannot fix.
  assert.doesNotMatch(page, /note\?\.includes\(/);
  // Outside the per-person section, so it is not repeated under each person.
  const personSection = page.slice(page.indexOf("function PersonPremiums"), page.indexOf("export default"));
  assert.doesNotMatch(personSection, /left-out-next-step/);
});
test("a role is nothing until the server confirms it: both role hooks start unknown", () => {
  const hooks = readFileSync("components/household-role.tsx", "utf8");
  assert.equal(hooks.split('useState<"owner" | "member" | null>(null)').length - 1, 3);
  assert.doesNotMatch(hooks, /useState<"owner" \| "member" \| null>\("(owner|member)"\)/);
  assert.match(hooks, /export function useHouseholdRole\(\): "owner" \| "member" \| null \{[\s\S]*?return role;\n\}/);
});
test("Payments' empty states tell only a confirmed owner to upload, and a confirmed member that the owner can", () => {
  // A person with no premium on file, where someone else has one: "No premium found yet." is already said above the row,
  // so the row only adds the step, and adds nothing while the role is unknown.
  // A person whose only unread document waits for its password gets that step in the same place (TE2 round 60 #3).
  assert.ok(page.includes('const uploadRow=asksToUpload(p)&&!applicationOnly?(p.reading?<div className="empty-row" data-testid="premium-still-reading">{readingPremiumLine(person.display_name,p.reading)}</div>:lockedUnowned?<div className="empty-row" data-testid="premium-locked-unowned">{lockedUnowned.text} {lockedUnowned.step}{step==="owner"?<> <Link href="/policies" className="text-link">Open Documents</Link></>:null}</div>:waitsForPassword?<div className="empty-row" data-testid="premium-needs-password">{waitsForPassword.title} {waitsForPassword.step}</div>:couldNotRead?<div className="empty-row" data-testid="premium-not-read">{couldNotRead.title}{step==="owner"?<> <Link href="/policies" className="text-link">Open Documents</Link></>:" The household owner can open it on Documents."}</div>:<div className="empty-row" data-testid="no-premium-on-file">{step==="owner"?<>Upload a policy schedule, renewal notice or receipt on <Link href="/policies" className="text-link">Documents</Link>.</>:<>The household owner can upload a policy schedule, renewal notice or receipt.</>}</div>):null;'))
  // All they have on file could not be read: said beside the name, never for a person with a document that was read (TE2 round 179 #1).
  assert.ok(page.includes("const couldNotRead=person.notRead&&!waitsForPassword&&!person.read&&(person.notRead.failed??0)>=person.notRead.count?personNotRead("));
  // Shown once: in the list when there is no left-out note, after the note when there is one (TE2 round 79 #5).
  assert.ok(page.includes("{!noteShown&&step&&uploadRow}") && page.includes("{noteShown&&step&&uploadRow}"));
  assert.ok(page.indexOf("{noteShown&&<LeftOutNote") < page.indexOf("{noteShown&&step&&uploadRow}"), "the note, then the step");;
  // Nobody has a premium yet (a new household): the step is said once for the page, not under each person.
  assert.ok(page.includes("const allEmpty = !!people?.length && people.every((person) => noPremium(person.premiums) && !person.premiums.note && !person.premiums.missing.length);"), "a person with a left-out note or a missing premium keeps their section; the one empty card never hides a printed premium");
  assert.ok(page.includes("{!allEmpty&&people?.map((person)=><PersonPremiums person={person} step={role} people={people} unownedLocked={unownedLocked} key={person.id}/>)}"), "a new household gets one card, not a heading per person");
  assert.match(page, /for anyone in your household":` for \$\{people!\[0\]\.display_name\}`/);
  assert.match(page, /people!\.length>1\?" for anyone in your household"/, "several people: no one is named; one person: named");
  assert.ok(page.includes('{role&&unread!==undefined&&<p data-testid="no-premiums-next-step">{heldReading?<span data-testid="premiums-still-reading">{stillReadingUploadsLine(readingDocs,!isOwner)}</span>:readDocs?noPremiumConfirmedLine(readDocs,unread??0,!isOwner,counts?.locked??unread??0):unread?<UnreadUploadsLine count={unread} member={!isOwner}/>:readingDocs?<span data-testid="premiums-still-reading">{stillReadingUploadsLine(readingDocs,!isOwner)}</span>:role==="owner"?<>Upload a policy schedule, renewal notice or receipt, and what each person&rsquo;s cover costs is listed here.</>:<>The household owner can upload a policy schedule, renewal notice or receipt, and what each person&rsquo;s cover costs is listed here.</>}</p>}'));
  assert.ok(page.includes('{isOwner&&unread!==undefined&&!unread&&!readDocs&&!readingDocs&&<Link href="/policies" className="button primary"><Icon name="upload"/>Upload a document</Link>}'), "the upload button only for a confirmed owner with nothing unread (unread uploads get the way to Documents instead), and not before the count is known, so it never flashes and is then swapped out (Test engineer, PR 836)");
  const hook = readFileSync("components/unread-uploads.tsx", "utf8");
  const unreadHook = hook.slice(hook.indexOf("export function useUnreadUploads"), hook.indexOf("export function", hook.indexOf("export function useUnreadUploads") + 10));
  assert.match(unreadHook, /useState<number \| null \| undefined>\(undefined\)/, "unknown until loaded");
  assert.match(unreadHook, /if \(!d\?\.policies\) \{ setCount\(null\); return; \}/, "an unreadable list settles to null, so the button then shows");
  assert.match(unreadHook, /\.catch\(\(\) => \{ if \(live\) setCount\(null\); \}\)/);
  assert.match(unreadHook, /AbortSignal\.timeout\(10000\)/, "a list that never arrives settles too");
  assert.match(page, /\{allEmpty&&<div className="empty-card premiums-nothing-yet" data-testid="no-premiums-yet">/);
  assert.equal(page.split('data-testid="no-premiums-next-step"').length - 1, 1);
  // Uploads that were not read are said instead, to a confirmed owner or member (asked only once the role is known, on an empty page).
  assert.ok(page.includes("const counts = useUploadCounts(role !== null && (!!people || peopleFailed));"));
  assert.ok(page.includes("const unread = counts === undefined || counts === null ? counts : counts.unread;"));
  // A total shown while an upload is unread says once that a premium in it isn't counted (new-household score round 10).
  assert.ok(page.includes('{!allEmpty&&!!people?.length&&!!unread&&<p className="note" data-testid="premiums-unread-note">'));
  assert.ok(page.includes("{notReadWords(unread,counts?.locked??unread)}, so a premium in {unread===1?\"it\":\"them\"} isn’t counted here."));
  // No people in the household.
  assert.ok(page.includes('data-testid="no-people">{role==="owner"?<>Add the people your policies cover in <Link href="/family" className="text-link">Family</Link> first, then upload their documents.</>:<>No one has been added to this household yet.{role==="member"?" The household owner adds people and uploads their documents.":null}</>}'));
  // No payment records.
  assert.ok(page.includes('<div className="empty-card">No payment records yet.{unread||unread===undefined||allEmpty||readingDocs||(people&&!receiptsCanHelp(people))?null:role==="owner"?<> Upload the latest receipt or renewal notice from an insurer on <Link href="/policies" className="text-link">Documents</Link>.</>:role==="member"?" The household owner can upload the latest receipt or renewal notice from an insurer.":null}'));
  // Every "upload" instruction on the page sits behind a confirmed owner.
  for (const line of page.split("\n").filter((l) => /[Uu]pload (a|the|their)/.test(l) && !l.trim().startsWith("//") && !l.includes("{/*")))
    assert.match(line, /(role|step)==="owner"\?|isOwner&&/, line.slice(0, 80));
});

test("left-out reasons and payment records fold behind their headings; loading, failure and 'none yet' stay in view (DC 15 Dec: cluttered)", () => {
  assert.match(page, /<details className="premium-left-out" data-testid="premium-left-out">\s*<summary className="premium-left-out-title"><Icon name="receipt"\/>\{total\?"Not counted in the total":"Premiums left out"\}<\/summary>/);
  // With no total shown, the heading never points at one (TE2 round 69 #3).
  assert.match(page, /<LeftOutNote note=\{note\} total=\{p\.totals\.length>0\} elsewhere=\{p\.elsewhereNote\}\/>/);
  assert.match(page, /\{records&&records\.length>0\?<details className="payment-records"/);
  const after = page.slice(page.indexOf("</details>:<div className=\"section-heading\">"));
  assert.ok(after.length > 0 && /Your payments could not be loaded/.test(after) && /Loading your payments/.test(after) && /No payment records yet\./.test(after), "status lines sit outside the fold");
});

// Uploads still being read (TE2 round 109 #2/#4): the empty Premiums page says so instead of asking for an upload, and
// Home's empty card drops "ask DearPolicy what it covers" while documents are being read.
test("uploads still being read are said, not asked for again", () => {
  assert.equal(stillReadingUpload({ processing_status: "queued" }), true);
  assert.equal(stillReadingUpload({ processing_status: "extracting" }), true);
  assert.equal(stillReadingUpload({ processing_status: "indexing", processing_stalled: false }), true);
  assert.equal(stillReadingUpload({ processing_status: "indexing", processing_stalled: true }), false, "a stalled read is not said to be under way");
  assert.equal(stillReadingUpload({ processing_status: "ready" }), false);
  assert.equal(stillReadingUpload({ processing_status: "failed" }), false);
  assert.equal(stillReadingUploadsLine(1, false), "Your upload is still being read, so nothing shows here yet.");
  assert.equal(stillReadingUploadsLine(3, false), "3 of your uploads are still being read, so nothing shows here yet.");
  assert.equal(stillReadingUploadsLine(1, true), "The household’s upload is still being read, so nothing shows here yet.");
  assert.equal(stillReadingUploadsLine(2, true), "2 of the household’s uploads are still being read, so nothing shows here yet.");
  const page = readFileSync("app/records/page.tsx", "utf8"), hook = readFileSync("components/unread-uploads.tsx", "utf8"), home = readFileSync("app/page.tsx", "utf8");
  assert.ok(hook.includes("reading: d.policies.filter(stillReadingUpload).length"));
  assert.ok(page.includes("const readingDocs = (counts?.reading ?? 0) || heldReading;"));
  assert.ok(page.indexOf(":readingDocs?<span") > page.indexOf(":unread?<UnreadUploadsLine") && page.indexOf(":readingDocs?<span") < page.indexOf(':role==="owner"?<>Upload a policy schedule, renewal notice or receipt'), "after unread uploads, before the upload ask");
  assert.ok(home.includes(':(active?.policy_count??0)>0&&data?.reading?<>No cover card for {name??"this person"} yet.</>:(active?.policy_count??0)>0?<>No cover card'));
  // Everything is read and nothing gave a card: "yet" would promise one (TE2 on #1464: the only cover had ended).
  assert.ok(home.includes('<>No cover card for {name??"this person"}. {documentsOnFile('));
});

// A policy whose every document is still being read (the benefit table's "waiting") is held back on the server and said
// to be being read, never "no premium could be confirmed" with an upload ask (TE2 on #1288).
test("policies still being read are held back by the server and said to be being read", () => {
  assert.equal(readingPremiumLine("Jonathan", 1), "Jonathan’s policy is still being read, so its premium isn’t shown yet.");
  assert.equal(readingPremiumLine("Jonathan", 2), "Jonathan’s 2 policies are still being read, so their premiums aren’t shown yet.");
  const summary = readFileSync("lib/policies/premium-summary.ts", "utf8"), counted = readFileSync("lib/policies/counted-premiums.ts", "utf8"), route = readFileSync("app/api/premiums/summary/route.ts", "utf8"), page = readFileSync("app/records/page.tsx", "utf8");
  assert.ok(summary.includes("if (unpaidHere && table?.waiting && c.documents.length && c.documents.every((d) => table.waiting!.has(d.id))) { reading++; readingNames.push(c.name); return false; }"), "only a policy with no premium, and only when every document of it is waiting");
  assert.ok(summary.includes("...(reading ? { reading } : {})"));
  assert.ok(counted.includes("if (waiting) for (const d of loaded.documents) if (STILL_READING.has(d.state)) waiting.add(d.id);"));
  assert.ok(counted.includes("...(waiting ? { waiting } : {})") && counted.includes("...(summary.reading ? { reading: summary.reading } : {})"));
  assert.ok(route.includes("covers = await tableCoversByMember(accountId, marks, waiting);") && route.includes("covers ? covers.get(m.id) ?? [] : null, memo, waiting);"));
  assert.ok(page.includes("person.read&&asksToUpload(p)&&!p.reading?noPremiumInDocumentsLine("), "never 'no premium could be confirmed in X's documents' while they are being read");
  assert.ok(page.indexOf("p.reading?<div") < page.indexOf("data-testid=\"no-premium-on-file\""), "the reading line stands in for the upload row");
});

test("a person whose only papers are applications is told cover has not started, with no upload ask (TE2 round 121 #3)", () => {
  const page = readFileSync("app/records/page.tsx", "utf8");
  assert.ok(page.includes("const applicationOnly=asksToUpload(p)&&!!person.applications&&!person.notRead?.count&&!p.reading;"));
  assert.equal(applicationPremiumLine("Kai", 1), "Kai’s application is on file, but cover has not started, so there is no premium yet.");
  assert.equal(applicationPremiumLine("Kai", 2), "Kai’s 2 applications are on file, but cover has not started, so there is no premium yet.");
  const route = readFileSync("app/api/premiums/summary/route.ts", "utf8");
  assert.ok(route.includes("const applications = asksToUpload(premiums) ? await personApplications(accountId, m.id, NO_PREMIUM_ROLES).catch(() => 0) : 0;"));
});
console.log(`left-out-next-step: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error("  FAIL " + f); process.exit(1); }
