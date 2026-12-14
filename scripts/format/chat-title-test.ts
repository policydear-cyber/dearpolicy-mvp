/** Scripted test: a saved chat's title (its first question) is stored whole when it fits, otherwise cut between whole
 * letters and marked with "…"; Previous chats shows older unmarked cut titles with "…" and a blank one as "Untitled chat".
 *   npm run -s format:chat-title-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHAT_TITLE_MAX, shownChatTitle, storedChatTitle } from "@/lib/chat/title";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const lone = (s: string) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

test("a question that fits is stored whole, even at exactly the limit", () => {
  const exact = "a".repeat(CHAT_TITLE_MAX);
  assert.equal(storedChatTitle(exact), exact);
  assert.equal(storedChatTitle("Is my son covered?"), "Is my son covered?");
  assert.equal(shownChatTitle("a".repeat(CHAT_TITLE_MAX - 1)), "a".repeat(CHAT_TITLE_MAX - 1));
});

test("a longer question is cut within the limit and ends with one ellipsis, without a trailing space or comma", () => {
  const q = "Is the Accident Death and Dismemberment III rider on Charmaine's PruFlexiCash Protection Plus still, in force today and what does it pay?";
  const stored = storedChatTitle(q);
  assert.ok(stored.length <= CHAT_TITLE_MAX, `length ${stored.length}`);
  assert.ok(stored.endsWith("…") && !stored.endsWith("……"));
  assert.ok(!/[\s,]…$/.test(stored), stored);
  assert.ok(q.startsWith(stored.slice(0, -1)));
  assert.equal(shownChatTitle(stored), stored, "a marked title is shown as stored");
});

test("a cut landing on a comma, space or full stop drops it before the ellipsis", () => {
  for (const sep of [", ", " ", ". ", " - "]) {
    const head = "a".repeat(CHAT_TITLE_MAX - 1 - sep.length);
    const stored = storedChatTitle(head + sep + "b".repeat(50));
    assert.equal(stored, head + "…", JSON.stringify(sep));
  }
});

test("leading blanks never use up the limit; a cut on ellipses ends with only one", () => {
  const words = "What does my hospital plan pay for a ward stay and does it cover my son as well as my daughter now please";
  assert.equal(storedChatTitle(" ".repeat(120) + "Is my son covered?"), "Is my son covered?");
  const stored = storedChatTitle("\n".repeat(99) + words);
  assert.ok(stored.startsWith("What does my hospital plan") && stored.endsWith("…") && stored.length <= CHAT_TITLE_MAX, stored);
  const head = "a".repeat(CHAT_TITLE_MAX - 3);
  assert.equal(storedChatTitle(head + "……" + "b".repeat(50)), head + "…");
  assert.equal(storedChatTitle("…".repeat(150)), "");
});

test("without a letter splitter the cut still keeps whole code points", () => {
  const Segmenter = Intl.Segmenter;
  try {
    (Intl as { Segmenter?: unknown }).Segmenter = undefined;
    for (let pad = 90; pad <= 100; pad++) {
      const stored = storedChatTitle("x".repeat(pad) + "😀".repeat(10));
      assert.ok(stored.length <= CHAT_TITLE_MAX && stored.endsWith("…") && !lone(stored), `pad ${pad}: ${JSON.stringify(stored.slice(-4))}`);
    }
  } finally {
    (Intl as { Segmenter?: unknown }).Segmenter = Segmenter;
  }
});

test("the cut never splits an emoji, a flag, a family emoji or an accented letter", () => {
  for (const tail of ["😀", "🇸🇬", "👨‍👩‍👧", "é"]) {
    for (let pad = 90; pad <= 100; pad++) {
      const stored = storedChatTitle("x".repeat(pad) + tail.repeat(6));
      assert.ok(stored.length <= CHAT_TITLE_MAX && stored.length >= CHAT_TITLE_MAX - 9, `length ${stored.length}: the cut keeps as much as fits`);
      assert.ok(!lone(stored), `lone surrogate at pad ${pad} for ${tail}`);
      const body = stored.slice(0, -1).replace(/^x+/, "");
      assert.equal(body.length % tail.length, 0, `partial ${JSON.stringify(tail)} at pad ${pad}: ${JSON.stringify(body)}`);
    }
  }
});

test("an older title cut at the limit is shown with an ellipsis, minus a broken last letter or a trailing comma", () => {
  assert.equal(shownChatTitle("a".repeat(97) + ", b"), "a".repeat(97) + ", b…");
  assert.equal(shownChatTitle("a".repeat(98) + ", "), "a".repeat(98) + "…");
  assert.equal(shownChatTitle("a".repeat(99) + "\uD83D"), "a".repeat(99) + "…");
  assert.equal(shownChatTitle("a".repeat(99) + "�"), "a".repeat(99) + "…");
});

test("a blank title reads Untitled chat", () => {
  assert.equal(shownChatTitle(""), "Untitled chat");
  assert.equal(shownChatTitle("   "), "Untitled chat");
  assert.equal(storedChatTitle(" ".repeat(150)), "", "a long blank question is stored empty, not as a lone ellipsis");
  assert.equal(shownChatTitle("…"), "Untitled chat", "an older lone-ellipsis title reads Untitled chat");
  assert.equal(shownChatTitle(" ".repeat(CHAT_TITLE_MAX)), "Untitled chat");
});

test("the store saves the marked title for a new chat", () => {
  const store = readFileSync("lib/chat/store.ts", "utf8");
  assert.match(store, /\[args\.accountId,args\.memberId,storedChatTitle\(args\.title\)\]/);
  assert.doesNotMatch(store, /args\.title\.slice\(/);
});

console.log(`chat title: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
