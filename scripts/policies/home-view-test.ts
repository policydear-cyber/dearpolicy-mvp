/** Which Home a household sees (lib/format/home-view.ts): the first-visit welcome only when nothing at all is on file;
 * a person with nothing yet keeps the household's page with a note naming any policy a premium was found for.
 * Made-up households in several markets; pure, no I/O.
 *   node --import tsx scripts/policies/home-view-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { homeView, lockedUnownedLine, personNotRead } from "@/lib/format/home-view";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const fam = (...counts: number[]) => counts.map((policy_count) => ({ policy_count }));

test("a PDF uploaded for no one and waiting for its password may be this person's, never said to be (TE2 round 76 #5)", () => {
  assert.equal(lockedUnownedLine("Lucas Oliveira", 0), null);
  const one = lockedUnownedLine("Lucas Oliveira", 1)!;
  assert.equal(one.text, "One PDF on file needs its password. It may be Lucas Oliveira’s.");
  assert.equal(one.step, "Enter it on Documents.");
  const two = lockedUnownedLine("Aiko", 2, false)!;
  assert.equal(two.text, "2 PDFs on file need their passwords. They may be Aiko’s.");
  assert.equal(two.step, "The household owner can enter them on Documents.");
  // Home shows it only after its own document's unread state, named documents and uploads waiting to be assigned.
  const page = readFileSync("app/page.tsx", "utf8");
  const at = (s: string) => page.indexOf(s);
  assert.ok(at("const locked=lockedUnownedLine(") > at('data-waiting="true"'), "after the waiting branch");
  assert.ok(at("const locked=lockedUnownedLine(") > at("const unread=personNotRead("), "after the person's own unread documents");
});
test("a household with nothing on file gets the welcome", () => {
  assert.deepEqual(homeView({ covered: 0, personDocs: 0, family: fam(0, 0), unclaimed: 0, premiums: [] }), { empty: true, personEmpty: false, paidFor: [] });
  assert.equal(homeView({ covered: 0, personDocs: 0, family: [], unclaimed: 0, premiums: [] }).empty, true, "no members yet");
});
test("a person with nothing yet in a household that has documents keeps the household page", () => {
  const v = homeView({ covered: 0, personDocs: 0, family: fam(3, 1, 0), unclaimed: 0, premiums: [] });
  assert.equal(v.empty, false); assert.equal(v.personEmpty, true); assert.deepEqual(v.paidFor, []);
});
test("a premium found for that person names its policy, once, falling back to the insurer", () => {
  const v = homeView({ covered: 0, personDocs: 0, family: fam(2, 0), unclaimed: 0, premiums: [
    { product_name: "Sekolah Accident Guard", insurer: "Takaful Seri" }, { product_name: "Sekolah Accident Guard", insurer: "Takaful Seri" },
    { product_name: null, insurer: "Thames Mutual" }, { product_name: null, insurer: null }] });
  assert.equal(v.personEmpty, true); assert.deepEqual(v.paidFor, ["Sekolah Accident Guard", "Thames Mutual"]);
});
test("only premium records on file (no document anywhere) is not the welcome", () => {
  const v = homeView({ covered: 0, personDocs: 0, family: fam(0), unclaimed: 0, premiums: [{ product_name: "Junior Shield", insurer: null }] });
  assert.equal(v.empty, false); assert.equal(v.personEmpty, true); assert.deepEqual(v.paidFor, ["Junior Shield"]);
});
test("only a document nobody has claimed yet is not the welcome", () => {
  const v = homeView({ covered: 0, personDocs: 0, family: fam(0, 0), unclaimed: 1, premiums: [] });
  assert.equal(v.empty, false); assert.equal(v.personEmpty, true);
});
test("a person with a document sees their cover, never the nothing-yet note", () => {
  const v = homeView({ covered: 0, personDocs: 1, family: fam(1, 0), unclaimed: 0, premiums: [] });
  assert.equal(v.empty, false); assert.equal(v.personEmpty, false);
});
test("a person covered through a document linked only to someone else keeps their tiles", () => {
  // A group certificate names two people; at upload only one was chosen, but the table still gives the other a cover.
  const v = homeView({ covered: 1, personDocs: 0, family: fam(1, 0), unclaimed: 0, premiums: [] });
  assert.equal(v.empty, false); assert.equal(v.personEmpty, false);
  assert.equal(homeView({ covered: 1, personDocs: 0, family: fam(0, 0), unclaimed: 0, premiums: [] }).empty, false, "never the welcome either");
});
test("Home uses the helper, and the nothing-yet note never says not covered", () => {
  const home = readFileSync("app/page.tsx", "utf8");
  assert.match(home, /homeView\(\{/); assert.match(home, /covered:confirmed\.length/); assert.match(home, /personEmpty\?<PersonNothingYet/);
  const note = home.slice(home.indexOf("function PersonNothingYet"), home.indexOf("function EmptyPortfolio"));
  assert.ok(note.length > 0); assert.doesNotMatch(note, /not covered|no cover\b|uninsured/i);
});

test("an empty household whose uploads could not be read is told so, whoever each upload was for", () => {
  const route = readFileSync("app/api/dashboard/route.ts", "utf8");
  const home = readFileSync("app/page.tsx", "utf8");
  // The same count Home's attention list uses for unread "Not sure" uploads (claimable ones excluded).
  assert.match(route, /const unownedRead=await unownedNotFullyRead\(accountId,tableDocuments\);\n\s*const unowned=unownedRead\.ids\.filter\(\(id\)=>!claimable\.has\(id\)\)\.length;/);
  // Of those, the ones waiting only for their password, said on an empty person's Home (TE2 round 76 #5).
  assert.match(route, /const unownedLocked=Math\.min\(unownedRead\.locked\?\?0,unowned\);/);
  assert.match(route, /unclaimed:unclaimed\.rows,unownedLocked,/);
  assert.match(home, /lockedUnowned=\{data\?\.unownedLocked\?\?0\}/);
  // Empty: every upload of the household not fully read (one made for a person too; Test engineer, PR 820).
  assert.ok(route.includes("const householdUnread=empty?await householdNotFullyRead(accountId,tableDocuments):null,unreadIds=householdUnread?householdUnread.ids.filter((id)=>!claimable.has(id)):[];"));
  assert.ok(route.includes("const uploadsNotRead=householdUnread?unreadIds.length:unowned;"));
  // "couldn't be read" only when every one of them is a file that can't be read as it is.
  assert.ok(route.includes("const uploadsBroken=unreadIds.length>0&&unreadIds.every((id)=>householdUnread!.brokenIds?.includes(id)===true);"));
  assert.match(route, /uploadsNotRead,uploadsBroken,gapsPending/);
  assert.match(route, /const empty=Number\(q\.personal_docs\)===0&&!premiumItems\.length;/);
  assert.match(home, /<EmptyPortfolio hasFamily=\{!!data\?\.family\?\.length\} people=\{data\?\.family\?\.length\?\?0\} notRead=\{data\?\.uploadsNotRead\?\?0\} broken=\{data\?\.uploadsBroken===true\}\/>/);
});

test("A person with nothing on file, while uploaded documents wait for an owner, is sent to choose whose they are", () => {
  const home = readFileSync("app/page.tsx", "utf8");
  const note = home.slice(home.indexOf("function PersonNothingYet"), home.indexOf("function EmptyPortfolio"));
  assert.match(home, /waiting=\{isOwner\|\|role==="member"\?waitingForPerson\(data\?\.unclaimed\?\?\[\],active\?\.id,data\?\.family\?\?\[\]\):0\} owner=\{isOwner\}/, "only a confirmed owner or member, never while the role loads; only uploads that could be this person's (TE2 r64 #4)");
  // A confirmed member is told the document waits on the household owner, with no button (TE2 round 68 #3).
  assert.match(note, /\{owner\?<><p>\{waiting===1\?"A document you uploaded is"/, "the choose button only for a confirmed owner");
  assert.match(note, /:<p>\{waiting===1\?"A document is":`\$\{waiting\} documents are`\} waiting for the household owner to say whose \{waiting===1\?"it is":"they are"\}\.<\/p>\}<\/div>;/, "member wording, no button");
  assert.match(home, /const isOwner=useIsHouseholdOwner\(\);/);
  assert.match(note, /waiting for you to say whose \{waiting===1\?"it is":"they are"\}/, "singular and plural");
  assert.match(home, /className="section unclaimed-panel" id="whose-documents"/);
  assert.match(note, /if\(waiting>0\)/); assert.match(note, /href="#whose-documents"/);
  assert.match(note, /Choose whose/); assert.match(note, /Or upload another document/);
  assert.doesNotMatch(note.slice(note.indexOf("if(waiting>0)"), note.indexOf("return <div", note.indexOf("if(waiting>0)") + 20)), /is \{name\}'s|belongs? to \{name\}/, "never says the waiting documents are this person's");
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\[data-testid="person-nothing-yet"\] > \.text-link \{[^}]*min-height: 44px/, "the upload link is finger-sized");
  assert.match(css, /\.unclaimed-panel \{ scroll-margin-top: var\(--sp-4\); \}/, "a phone has no top bar (Test engineer, PR 817)");
  assert.match(css, /@media \(min-width: 901px\) \{ \.unclaimed-panel \{ scroll-margin-top: 10px; \} \}/, "clears the sticky top bar on computers (Critic, PR 823)");
  assert.match(css, /@media \(min-width: 901px\) \{ html:has\(\.app-shell\) \{ scroll-padding-block: 86px 8px; \} \}/, "with the 86px the page keeps clear, 96px in all");
});

test("The group-booklet hint in the waiting panel is no larger than the lead above it", () => {
  const home = readFileSync("app/page.tsx", "utf8"); const css = readFileSync("app/globals.css", "utf8");
  assert.match(home, /<p className="unclaimed-more">Covers several people\? /);
  assert.match(css, /\.unclaimed-more \{ font-size: var\(--fs-sm\);/);
});

test("The waiting panel speaks to an owner or a member only once the server confirms which (Test engineer, PR 830)", () => {
  const home = readFileSync("app/page.tsx", "utf8");
  const lead = home.slice(home.indexOf('<p className="unclaimed-lead">'), home.indexOf("</p>", home.indexOf('<p className="unclaimed-lead">')));
  assert.match(lead, /^<p className="unclaimed-lead">\{role==="owner"\?<>Choose who/, "owner wording only for a confirmed owner");
  // A member never sees the panel: choosing whose a document is is the owner's task (TE2 round 42 #5).
  assert.match(home, /\{!!data&&!!unclaimedHere\.length&&role!=="member"&&<section className="section unclaimed-panel"/, "no panel for a member");
  assert.doesNotMatch(lead, /The household owner can choose/, "no member wording left");
  assert.match(lead, /linked to anyone yet, so \{unclaimedHere\.length===1\?"it isn\\u2019t":"they aren\\u2019t"\} shown as anyone&rsquo;s cover/, "while the role loads or can't be read: words true for everyone");
  // Ask reads an unlinked document too (lib/simple-chat/library.ts LINKED_TO_NOBODY): never "DearPolicy doesn't use it" (TE2 round 50 #4).
  assert.doesNotMatch(lead, /doesn&rsquo;t use/);
  assert.doesNotMatch(lead, /canManage/);
  assert.match(home, /\{isOwner&&\(data\?\.family\?\.length\?\?0\)>1&&<p className="unclaimed-more">/, "the Documents hint only for a confirmed owner, and only with more than one person to choose (TE2 round 87 #1)");
});

test("A member reads who can upload for a person with nothing on file, with no upload button (TE2 round 31)", () => {
  const home = readFileSync("app/page.tsx", "utf8");
  const note = home.slice(home.indexOf("function PersonNothingYet"), home.indexOf("function EmptyPortfolio"));
  assert.match(home, /<PersonNothingYet [^>]*canUpload=\{canManage\}\/>/);
  assert.match(note, /\{canUpload\?"Upload":"The household owner can upload"\} \{paidFor\.length>1\?"their":"its"\} policy schedule or certificate/);
  assert.match(note, /\{canUpload\?"Upload":"The household owner can upload"\} a policy schedule or certificate that names \{name\}/);
  assert.match(note, /\{canUpload&&<Link href="\/policies" className="button primary"><Icon name="upload"\/>Upload a document<\/Link>\}/);
  assert.doesNotMatch(note.slice(note.indexOf("return <div className=\"empty-card\" data-testid=\"person-nothing-yet\">")), /<>Upload a policy/, "no bare upload sentence left for a member");
});

test("a person whose only document could not be read is never told nothing is on file (TE2 round 49 #3)", () => {
  const title = (c: number, f: number, l = 0) => personNotRead("Nils Lindqvist", c, f, l)?.title ?? null;
  assert.equal(title(0, 0), null);
  assert.equal(title(1, 1), "Nils Lindqvist’s document couldn’t be read.");
  assert.equal(title(2, 2), "2 of Nils Lindqvist’s documents couldn’t be read.");
  assert.equal(title(1, 0), "Nils Lindqvist’s document wasn’t fully read.");
  assert.equal(title(2, 1), "2 of Nils Lindqvist’s documents weren’t fully read.");
  assert.equal(personNotRead("Aiko", 1, 1)?.step, "Upload a clearer copy, or another policy schedule or certificate that names Aiko.");
  // TE2 round 123 #1: on Home every unread document's own step is under Needs your attention; none is repeated here.
  assert.deepEqual(personNotRead("Aiko", 1, 1, 0, true, true), { locked: false, title: "Aiko’s document couldn’t be read.", step: "" });
  assert.equal(personNotRead("Aiko", 2, 1, 0, true, true)?.step, "Upload a clearer copy, or another policy schedule or certificate that names Aiko.", "one read in part keeps the step");
  assert.equal(personNotRead("Aiko", 1, 1, 1, true, true)?.step, "Enter it on Documents.", "a locked PDF keeps its password step");
  assert.equal(personNotRead("Aiko", 1, 1, 0, false)?.step, "The household owner can upload a clearer copy, or another policy schedule or certificate that names Aiko.");
  const route = readFileSync("app/api/dashboard/route.ts", "utf8");
  assert.match(route, /personNotRead:\{count:notRead\.count,failed:notRead\.neverRead\?\?0,locked:notRead\.locked\?\?0\}/, "the dashboard sends the person's unread documents");
  const home = readFileSync("app/page.tsx", "utf8");
  const card = home.slice(home.indexOf("function PersonNothingYet"), home.indexOf("function HomeLoading"));
  assert.ok(card.indexOf("personNotRead(") > 0 && card.indexOf("personNotRead(") < card.indexOf("is on file yet"), "unread title comes before the nothing-on-file title");
  assert.match(home, /notRead=\{data\?\.personNotRead\}/);
});
test("a person whose unread documents are all locked PDFs is asked for the password, never a clearer copy (TE2, PR 1036)", () => {
  const one = personNotRead("Ada Obi", 1, 1, 1)!;
  assert.equal(one.locked, true); assert.equal(one.title, "Ada Obi’s document needs its password."); assert.equal(one.step, "Enter it on Documents.");
  assert.doesNotMatch(one.step, /clearer copy/);
  assert.equal(personNotRead("Ada Obi", 2, 2, 2, false)!.title, "2 of Ada Obi’s documents need their passwords.");
  assert.equal(personNotRead("Ada Obi", 2, 2, 2, false)!.step, "The household owner can enter them on Documents.");
  // A locked PDF beside a blank scan: the clearer-copy step still fits one of them, so the general card stays.
  assert.equal(personNotRead("Ada Obi", 2, 2, 1)!.locked, false);
  const card = readFileSync("app/page.tsx", "utf8");
  assert.match(card, /unread\.locked\?<Link href="\/policies"[^>]*>[^<]*<Icon name="documents"\/>Open Documents<\/Link>/);
  const nf = readFileSync("lib/policies/not-fully-read.ts", "utf8");
  assert.match(nf, /locked: rows\.rows\.filter\(\(r\) => waitsForPassword\(r\)\)\.length/);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`home view: ${passed} passed`);
