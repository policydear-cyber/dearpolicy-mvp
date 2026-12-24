/** Matching a name printed on a document to a family member when the name has accents or is in another script (made-up
 * people; pure logic, no database, network or model). Before, every accented letter was read as a space, so:
 *  - "JOSE GARCIA" on a schedule never matched the profile "José García" (insurers print names without accents);
 *  - "Trần Thị Hằng" matched the profile "Trần Thị Hồng" exactly: one sister's policy was put under the other;
 *  - a name in its own script ("Иван Петров") matched no one, not even its own profile.
 * Rule: an accented letter is the letter under its accent; two names with different accents on the same word are two
 * people; a plain a-z name behaves exactly as before.
 *   npm run -s policies:accented-name-match-test */
import assert from "node:assert/strict";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => unknown) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main() {
  const { findFamilyMatchWithKind, familyNameCandidates } = await import("@/lib/policies/linking");
  const { normalizePersonName, nameAccentsConflict } = await import("@/lib/insurance");
  const fam = (...names: (string | [string, string])[]) => names.map((n, i) => ({ id: String(i), display_name: typeof n === "string" ? n : n[0], preferred_name: typeof n === "string" ? null : n[1], relationship: "other" }));
  const match = (printed: string, ...names: (string | [string, string])[]) => { const m = findFamilyMatchWithKind(printed, fam(...names)); return m ? `${m.member.display_name} (${m.kind})` : null; };

  await test("A1 a name printed without its accents is the accented profile (several languages)", () => {
    assert.equal(match("JOSE GARCIA", "José García"), "José García (exact)");
    assert.equal(match("Garcia, Jose", "José García", "Ana García"), "José García (exact)");
    assert.equal(match("Francois Lefevre", "François Lefèvre"), "François Lefèvre (exact)");
    assert.equal(match("SOREN OSTERGARD", "Søren Østergård"), "Søren Østergård (exact)");
    assert.equal(match("NGUYEN VAN DUC", "Nguyễn Văn Đức"), "Nguyễn Văn Đức (exact)");
    assert.equal(match("Lukasz Wojcik", "Łukasz Wójcik"), "Łukasz Wójcik (exact)");
    assert.equal(match("MR JURGEN MULLER", "Jürgen Müller"), "Jürgen Müller (partial)");
    assert.equal(match("Siobhan O'Connor-Muller", "Siobhán O’Connor-Müller"), "Siobhán O’Connor-Müller (exact)");
  });
  await test("A2 and the other way: an accented printing is the profile typed without accents", () => {
    assert.equal(match("Zoë O’Brien", "Zoe O'Brien"), "Zoe O'Brien (exact)");
    assert.equal(match("José García", "Jose Garcia"), "Jose Garcia (exact)");
    // A profile typed with only some of its accents says its plain word is plain: it is not linked on its own (Test
    // engineer on #1372; the cost of never linking "Nguyễn Thị Lân" to "Nguyễn Thị Lan").
    assert.equal(match("José García", "Jose García"), null, "a profile typed with only some of its accents is asked about");
  });
  await test("A9 a level-tone word is not its accented neighbour, either way round (Test engineer)", () => {
    for (const [x, y] of [["Nguyễn Thị Lan", "Nguyễn Thị Lân"], ["Trần Văn An", "Trần Văn Ân"], ["Lê Thị Anh", "Lê Thị Ánh"], ["Phạm Thị Hoa", "Phạm Thị Hòa"], ["Nguyễn Thị Thu", "Nguyễn Thị Thư"]]) {
      assert.equal(match(x, y), null, `${x} on a document, profile ${y}`);
      assert.equal(match(y, x), null, `${y} on a document, profile ${x}`);
    }
    assert.equal(match("Nguyễn Thị Lân Anh", "Nguyễn Thị Lan"), null, "nor as part of a longer name");
    assert.equal(match("Trần Văn Mính", "Trần Văn Minh", "Trần Văn Mịnh"), null, "neither profile is the printed name");
    assert.equal(match("Lê Hạnh", ["Le Hanh", "Hành"]), null, "the name they go by carries another accent");
  });
  await test("A10 one schedule naming two people who differ by an accent: each keeps her own cover (Test engineer)", async () => {
    const { syncInsuredPersonToMember } = await import("@/lib/policies/linking");
    const cover = (amount: number) => [{ category: "Life", amount, currency: "SGD", productName: "Made-Up Term", notes: null, sourcePage: 1, evidenceText: `Sum assured S$${amount}`, evidenceVerified: true }];
    for (const [first, second] of [["Nguyễn Thị Thu", "Nguyễn Thị Thư"], ["Lê Hạnh", "Lê Hành"]]) {
      const extraction = { personalCoverageConfirmed: true, insuredPeople: [{ name: first, coverages: cover(100000) }, { name: second, coverages: cover(900000) }], paymentRecords: [] } as never;
      for (const [name, amount] of [[first, 100000], [second, 900000]] as const) {
        const stored: unknown[] = [];
        const db = { query: async (sql: string, params: unknown[]) => { if (/INSERT INTO policy_coverages/.test(sql)) stored.push(params[4]); return { rows: [], rowCount: 0 }; } } as never;
        await syncInsuredPersonToMember({ accountId: "a", sourcePolicyId: "p", familyMemberId: "m", detectedName: name, extraction, householdChoice: true, db });
        assert.deepEqual(stored, [amount], `${name} is given ${amount}`);
      }
    }
  });
  await test("A12 a payment printed without accents that fits two listed people is written to neither; one it fits alone is still theirs (Test engineer)", async () => {
    const { syncInsuredPersonToMember } = await import("@/lib/policies/linking");
    const run = async (people: string[], detected: string, payer: string) => {
      const extraction = { personalCoverageConfirmed: false, insuredPeople: people.map((name) => ({ name, coverages: [] })), paymentRecords: [{ amount: 555, currency: "SGD", insuredPersonName: payer }] } as never;
      const stored: unknown[] = [];
      const db = { query: async (sql: string, params: unknown[]) => { if (/INSERT INTO premium_records/.test(sql)) stored.push(params[6]); return { rows: [], rowCount: 0 }; } } as never;
      await syncInsuredPersonToMember({ accountId: "a", sourcePolicyId: "p", familyMemberId: "m", detectedName: detected, extraction, householdChoice: true, db });
      return stored;
    };
    const sisters = ["Nguyễn Thị Thu", "Nguyễn Thị Thư"];
    for (const who of sisters) assert.deepEqual(await run(sisters, who, "NGUYEN THI THU"), [], `${who}: the stripped name fits both`);
    assert.deepEqual(await run(sisters, sisters[1], "Nguyễn Thị Thư"), [555]);
    assert.deepEqual(await run(sisters, sisters[0], "Nguyễn Thị Thư"), []);
    assert.deepEqual(await run(["José García", "Ana García"], "José García", "JOSE GARCIA"), [555], "it fits one person alone");
  });
  await test("A13 a page that prints one sister's name is not about the other (Test engineer)", async () => {
    const { nameOnPage, otherLife } = await import("@/lib/benefit-table/lives");
    const page = "Life assured: Nguyễn Thị Thư\nSum assured\tS$200,000\nAnnual premium\tS$2,480";
    assert.equal(nameOnPage("Nguyễn Thị Thư", page), true);
    assert.equal(nameOnPage("Nguyễn Thị Thu", page), false);
    assert.equal(nameOnPage("Trần Văn An", "Life assured: Trần Văn Ân"), false);
    assert.equal(nameOnPage("Nguyen Thi Thu", page), true, "a profile typed without accents says nothing about them");
    assert.equal(nameOnPage("Nguyễn Thị Thu", "Life assured: NGUYEN THI THU"), true, "nor does a page printed without them");
    assert.equal(nameOnPage("José García", "Insured: García, José"), true);
    assert.equal(nameOnPage("Tan Wei Ling", "Insured: TAN WEI LING"), true);
    assert.equal(otherLife(page, "Nguyễn Thị Thu", ["Nguyễn Thị Thu", "Nguyễn Thị Thư"]), true, "the sister named on the page is another life");
    assert.equal(otherLife(page, "Nguyễn Thị Thư", ["Nguyễn Thị Thư"]), false);
  });
  await test("J4 a joined printing with another accent is not that person (Test engineer)", () => {
    assert.equal(match("Nguyễn Thịlân", "Nguyễn Thị Lan"), null);
    assert.equal(match("Nguyễn Thịlan", "Nguyễn Thị Lan"), "Nguyễn Thị Lan (partial)");
    assert.equal(match("NGUYEN THILAN", "Nguyễn Thị Lan"), "Nguyễn Thị Lan (partial)");
  });
  await test("A11 a profile that also carries the name in another script is still the Latin printing (Test engineer)", () => {
    assert.equal(match("TAN WEI LING", "Tan Wei Ling 陳慧玲"), "Tan Wei Ling 陳慧玲 (exact)");
    assert.equal(match("陳慧玲", "Tan Wei Ling 陳慧玲"), "Tan Wei Ling 陳慧玲 (exact)");
    assert.equal(match("TAN WEI LING", "Tan Wei Lin 陳慧玲"), null, "the Latin words must still be the same");
    assert.equal(match("陳大文", "Tan Wei Ling 陳慧玲"), null);
  });
  await test("J3 a long repetitive printing is answered at once", () => {
    const started = Date.now();
    assert.equal(match("Tan " + "ab ".repeat(21).trim(), "Tan " + "abab ".repeat(10).trim()), null);
    assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms`);
  });
  await test("A3 two different names are never one person because their accented letters were dropped", () => {
    assert.equal(match("Trần Thị Hằng", "Trần Thị Hồng"), null);
    assert.equal(match("Nguyễn Văn Đạt", "Nguyễn Văn Đức"), null);
    assert.equal(match("Renée Dubois", "René Dubois"), null);
    assert.equal(match("Ángel Núñez", "Ana Núñez"), null);
    assert.notEqual(normalizePersonName("Trần Thị Hằng"), normalizePersonName("Trần Thị Hồng"));
    assert.equal(match("Trần Thị Hằng", "Trần Thị Hồng", "Trần Thị Hằng"), "Trần Thị Hằng (exact)", "each sister gets her own");
  });
  await test("A4 names that differ only by accent are two people when both are printed with accents; printed plain, both fit and no one is guessed", () => {
    assert.equal(nameAccentsConflict("Nguyễn Thu", "Nguyễn Thư"), true, "a plain word beside accented words is plain on purpose");
    assert.equal(nameAccentsConflict("NGUYEN THU", "Nguyễn Thư"), false, "a printing with no accent at all says nothing");
    assert.equal(nameAccentsConflict("Lê Hạnh", "Lê Hành"), true);
    assert.equal(match("Nguyễn Thư", "Nguyễn Thu"), null, "the profile's Thu is written beside an accented word: another name");
    assert.equal(match("Nguyễn Thư", "Nguyen Thu"), "Nguyen Thu (exact)", "the profile was typed plain throughout: the usual unaccented form");
    assert.equal(match("Lê Hạnh", "Lê Hành"), null);
    assert.equal(match("Lê Hạnh", "Lê Hành", "Lê Hạnh"), "Lê Hạnh (exact)");
    assert.equal(match("LE HANH", "Lê Hành", "Lê Hạnh"), null);
    assert.equal(familyNameCandidates("LE HANH", fam("Lê Hành", "Lê Hạnh")).members.length, 2);
    assert.equal(nameAccentsConflict("JOSE GARCIA", "José García"), false);
    assert.equal(nameAccentsConflict("José García", "José Garcia"), true, "one word plain beside an accented one");
    assert.equal(nameAccentsConflict("José García", "JOSE GARCIA"), false);
    assert.equal(nameAccentsConflict("Tan Wei Ling", "Tan Wei Ling"), false);
  });
  await test("A5 a name in its own script matches its own profile, and only it", () => {
    assert.equal(match("Иван Петров", "Иван Петров"), "Иван Петров (exact)");
    assert.equal(match("Иван Петров", "Пётр Иванов"), null);
    assert.equal(match("陳大文", "陳大文", "陳小文"), "陳大文 (exact)");
    assert.equal(match("Γιώργος Παπαδόπουλος", "Γιώργος Παπαδόπουλος"), "Γιώργος Παπαδόπουλος (exact)");
    assert.equal(match("Иван Петров", "Ivan Petrov"), null, "another script is never guessed across");
  });
  await test("A7 the marks of other scripts are part of the name: two names that differ by a vowel sign are two people (Critic)", () => {
    assert.notEqual(normalizePersonName("राम शर्मा"), normalizePersonName("रमा शर्मा"));
    assert.equal(match("राम शर्मा", "रमा शर्मा"), null);
    assert.equal(match("राम शर्मा", "राम शर्मा", "रमा शर्मा"), "राम शर्मा (exact)");
    assert.equal(match("रमा शर्मा", "राम शर्मा", "रमा शर्मा"), "रमा शर्मा (exact)");
    assert.equal(match("สมชาย ใจดี", "สมชาย ใจดี"), "สมชาย ใจดี (exact)");
    assert.notEqual(normalizePersonName("ใจดี"), normalizePersonName("ใจด"));
    assert.equal(match("김민준", "김민준", "김민지"), "김민준 (exact)");
    assert.equal(match("محمد علي", "محمد علي"), "محمد علي (exact)");
  });
  await test("A8 of two profiles alike once accents are off, the one written as printed is the one; printed plain, no one is guessed", () => {
    assert.equal(match("Thư Nguyen", "Thu Nguyen", "Thư Nguyen"), "Thư Nguyen (exact)");
    assert.equal(match("Thu Nguyen", "Thu Nguyen", "Thư Nguyen"), "Thu Nguyen (exact)");
    assert.equal(match("THU NGUYEN", "Thú Nguyen", "Thư Nguyen"), null);
  });
  await test("A6 plain a-z names normalise exactly as before, and the existing rules are unchanged", () => {
    const before = (v: string) => v.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
    for (const n of ["Tan Wei Ling", "TAN, WEI-LING (S1234567A)", "Mohammed Faizal bin Abdullah", "O'Connor  Mary-Jane", "Ravi s/o Kumar", "Dr. Rajesh Kumar Jr.", "  Lee\tAh Kow 2 ", ""]) assert.equal(normalizePersonName(n), before(n), n);
    assert.equal(match("Mei Ling Tan", "Tan Mei Ling"), "Tan Mei Ling (exact)");
    assert.equal(match("Ms Tan Mei Ling", ["Tan Mei Ling", "Mei"]), "Tan Mei Ling (partial)");
    assert.equal(match("Alice Wong", "Tan Mei Ling", "Tan Wei Jie"), null);
    assert.equal(match("Tan", "Tan Mei Ling"), null);
    assert.equal(match("Josephine Tan", "Josephine", "Tan"), null);
    assert.equal(match("Juergen Mueller", "Jürgen Müller"), null, "a respelling is not guessed");
  });

  await test("J1 a given name written as one word or as its syllables is the same person (a partial match)", () => {
    assert.equal(match("Tan Weiling", "Tan Wei Ling"), "Tan Wei Ling (partial)");
    assert.equal(match("TAN WEI LING", "Tan Weiling"), "Tan Weiling (partial)");
    assert.equal(match("Weiling Tan", "Tan Wei Ling"), "Tan Wei Ling (partial)");
    assert.equal(match("Ms Lim Xiaohui", "Lim Xiao Hui", "Lim Xiao Ming"), "Lim Xiao Hui (partial)");
    assert.equal(match("Maryann Lee", "Mary Ann Lee"), "Mary Ann Lee (partial)");
    assert.equal(match("Nguyen Vanduc", "Nguyễn Văn Đức"), "Nguyễn Văn Đức (partial)");
  });
  await test("J2 never a match from parts that do not make the whole name, and never a guess between two", async () => {
    const { sameWhenJoined } = await import("@/lib/family/name-words");
    assert.equal(match("Tan Weiling", "Tan Wei Ling", "Tan Weiling"), "Tan Weiling (exact)", "the name as printed wins");
    assert.equal(match("Tan Weiling", "Tan Wei Ling", "Tan Wei-Ling"), null, "two who fit");
    assert.equal(match("Tan Weiling", "Tan Wei Jie"), null);
    assert.equal(match("Tan Weiling", "Lim Wei Ling"), null);
    assert.equal(match("Tanwei Ling", "Tan Wei Ling"), "Tan Wei Ling (partial)");
    assert.equal(match("Weiling", "Tan Wei Ling"), null, "the family name is not printed");
    assert.equal(match("Tan Weilingtan", "Tan Wei Ling"), null);
    assert.equal(match("Tan Lingwei", "Tan Wei Ling"), null, "the syllables in another order are another name");
    assert.equal(sameWhenJoined("Weiling", "Wei Ling"), false, "no word is the same on both sides");
    assert.equal(sameWhenJoined("Tan W L", "Tan Wl"), false, "initials are not syllables");
    assert.equal(sameWhenJoined("Tan Wei Ling", "Tan Wei Ling"), false, "the same number of words is compared elsewhere");
    assert.equal(sameWhenJoined("Mr Tan Wei Ling", "TAN WEILING"), true);
  });

  console.log(`accented name match: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error("FAIL " + f); process.exit(1); }
}
main();
