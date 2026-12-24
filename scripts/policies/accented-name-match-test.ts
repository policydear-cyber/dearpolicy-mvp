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
function test(name: string, fn: () => unknown) {
  try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main() {
  const { findFamilyMatchWithKind, familyNameCandidates } = await import("@/lib/policies/linking");
  const { normalizePersonName, nameAccentsConflict } = await import("@/lib/insurance");
  const fam = (...names: (string | [string, string])[]) => names.map((n, i) => ({ id: String(i), display_name: typeof n === "string" ? n : n[0], preferred_name: typeof n === "string" ? null : n[1], relationship: "other" }));
  const match = (printed: string, ...names: (string | [string, string])[]) => { const m = findFamilyMatchWithKind(printed, fam(...names)); return m ? `${m.member.display_name} (${m.kind})` : null; };

  test("A1 a name printed without its accents is the accented profile (several languages)", () => {
    assert.equal(match("JOSE GARCIA", "José García"), "José García (exact)");
    assert.equal(match("Garcia, Jose", "José García", "Ana García"), "José García (exact)");
    assert.equal(match("Francois Lefevre", "François Lefèvre"), "François Lefèvre (exact)");
    assert.equal(match("SOREN OSTERGARD", "Søren Østergård"), "Søren Østergård (exact)");
    assert.equal(match("NGUYEN VAN DUC", "Nguyễn Văn Đức"), "Nguyễn Văn Đức (exact)");
    assert.equal(match("Lukasz Wojcik", "Łukasz Wójcik"), "Łukasz Wójcik (exact)");
    assert.equal(match("MR JURGEN MULLER", "Jürgen Müller"), "Jürgen Müller (partial)");
    assert.equal(match("Siobhan O'Connor-Muller", "Siobhán O’Connor-Müller"), "Siobhán O’Connor-Müller (exact)");
  });
  test("A2 and the other way: an accented printing is the profile typed without accents", () => {
    assert.equal(match("Zoë O’Brien", "Zoe O'Brien"), "Zoe O'Brien (exact)");
    assert.equal(match("José García", "Jose Garcia"), "Jose Garcia (exact)");
    assert.equal(match("José García", "Jose García"), "Jose García (exact)", "a profile typed with only some of its accents");
  });
  test("A3 two different names are never one person because their accented letters were dropped", () => {
    assert.equal(match("Trần Thị Hằng", "Trần Thị Hồng"), null);
    assert.equal(match("Nguyễn Văn Đạt", "Nguyễn Văn Đức"), null);
    assert.equal(match("Renée Dubois", "René Dubois"), null);
    assert.equal(match("Ángel Núñez", "Ana Núñez"), null);
    assert.notEqual(normalizePersonName("Trần Thị Hằng"), normalizePersonName("Trần Thị Hồng"));
    assert.equal(match("Trần Thị Hằng", "Trần Thị Hồng", "Trần Thị Hằng"), "Trần Thị Hằng (exact)", "each sister gets her own");
  });
  test("A4 names that differ only by accent are two people when both are printed with accents; printed plain, both fit and no one is guessed", () => {
    assert.equal(nameAccentsConflict("Nguyễn Thu", "Nguyễn Thư"), false, "accented on one side only");
    assert.equal(nameAccentsConflict("Lê Hạnh", "Lê Hành"), true);
    assert.equal(match("Nguyễn Thư", "Nguyễn Thu"), "Nguyễn Thu (exact)", "the profile was typed plain: the usual unaccented form");
    assert.equal(match("Lê Hạnh", "Lê Hành"), null);
    assert.equal(match("Lê Hạnh", "Lê Hành", "Lê Hạnh"), "Lê Hạnh (exact)");
    assert.equal(match("LE HANH", "Lê Hành", "Lê Hạnh"), null);
    assert.equal(familyNameCandidates("LE HANH", fam("Lê Hành", "Lê Hạnh")).members.length, 2);
    assert.equal(nameAccentsConflict("JOSE GARCIA", "José García"), false);
    assert.equal(nameAccentsConflict("José García", "José Garcia"), false);
    assert.equal(nameAccentsConflict("Tan Wei Ling", "Tan Wei Ling"), false);
  });
  test("A5 a name in its own script matches its own profile, and only it", () => {
    assert.equal(match("Иван Петров", "Иван Петров"), "Иван Петров (exact)");
    assert.equal(match("Иван Петров", "Пётр Иванов"), null);
    assert.equal(match("陳大文", "陳大文", "陳小文"), "陳大文 (exact)");
    assert.equal(match("Γιώργος Παπαδόπουλος", "Γιώργος Παπαδόπουλος"), "Γιώργος Παπαδόπουλος (exact)");
    assert.equal(match("Иван Петров", "Ivan Petrov"), null, "another script is never guessed across");
  });
  test("A6 plain a-z names normalise exactly as before, and the existing rules are unchanged", () => {
    const before = (v: string) => v.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
    for (const n of ["Tan Wei Ling", "TAN, WEI-LING (S1234567A)", "Mohammed Faizal bin Abdullah", "O'Connor  Mary-Jane", "Ravi s/o Kumar", "Dr. Rajesh Kumar Jr.", "  Lee\tAh Kow 2 ", ""]) assert.equal(normalizePersonName(n), before(n), n);
    assert.equal(match("Mei Ling Tan", "Tan Mei Ling"), "Tan Mei Ling (exact)");
    assert.equal(match("Ms Tan Mei Ling", ["Tan Mei Ling", "Mei"]), "Tan Mei Ling (partial)");
    assert.equal(match("Alice Wong", "Tan Mei Ling", "Tan Wei Jie"), null);
    assert.equal(match("Tan", "Tan Mei Ling"), null);
    assert.equal(match("Josephine Tan", "Josephine", "Tan"), null);
    assert.equal(match("Juergen Mueller", "Jürgen Müller"), null, "a respelling is not guessed");
  });

  console.log(`accented name match: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error("FAIL " + f); process.exit(1); }
}
main();
