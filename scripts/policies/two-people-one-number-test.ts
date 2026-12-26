/** Two people's own papers under one policy number are two covers: neither is "an earlier schedule", a copy or a duplicate of
 * the other (TE2 round 194). The real settling rule and evidence notes on a disposable PostgreSQL, for made-up households.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:two-people-one-number-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { differentPeople, mayBeOnePerson, namedOnlyIn } from "@/lib/policies/insured-names";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

async function main() {
  await test("one person's name printed another way is one person; two people of one family are two", () => {
    for (const [a, b] of [["Rosa Santos", "SANTOS, ROSA"], ["Mdm Tan Mei Ling", "Tan Mei Ling"], ["R. Santos", "Rosa Santos"], ["Nora Aziz", "Nora Binte Aziz"], ["José García", "JOSE GARCIA"], ["Rosa Sant0s", "Rosa Santos"], ["Santos", "Rosa Santos"],
      ["Siti Nur binte Ali", "Siti Nur Bte Ali"], ["Tan Wei Ming", "Tan Weiming"], ["Mary-Ann Lee", "Maryann Lee"], ["Mohd Faiz", "Mohamed Faiz"], ["Hassan B. Yusof", "Hassan bin Yusof"], ["D'Cruz, Ana", "Ana DCruz"]])
      assert.ok(mayBeOnePerson(a, b) && mayBeOnePerson(b, a), `${a} / ${b}`);
    for (const [a, b] of [["Rosa Santos", "Theo Santos"], ["Tan Mei Ling", "Tan Mei Lin"], ["Tan Wei Ming", "Tan Wei Jie"], ["R. Santos", "Theo Santos"], ["Nguyễn Thị Thu", "Nguyễn Thị Thư"], ["Lim Lim Hua", "Lim Hua Tan"],
      ["Daniel Santos", "Daniela Santos"], ["Robert Lee", "Roberta Lee"], ["Theo Santos", "Theodore Santos"], ["Marian Lee", "Marion Lee"], ["Tan Weiting", "Tan Weiling"], ["Tan Jiajun", "Tan Jialun"], ["Tan Weihan", "Tan Weinan"], ["Rosa Santcs", "Rosa Santos"]])
      assert.ok(!mayBeOnePerson(a, b) && !mayBeOnePerson(b, a), `${a} / ${b}`);
    const p = (name: string, member: string | null = null) => ({ name, member });
    assert.deepEqual(namedOnlyIn([p("Rosa Santos"), p("Theo Santos")], [p("T. Santos")]), [p("Rosa Santos")]);
    assert.equal(differentPeople([p("Rosa Santos")], []), false);
    assert.deepEqual(namedOnlyIn([p("Rosa Santos")], []), []);
    // A link to a family member goes before the spelling; with one link missing, the spelling decides.
    assert.equal(differentPeople([p("Liz Tan", "a")], [p("Elizabeth Tan", "a")]), false);
    assert.equal(differentPeople([p("R. Santos", "a")], [p("Rosa Santos", "b")]), true);
    assert.equal(differentPeople([p("Rosa Santos", "a")], [p("SANTOS ROSA")]), false);
  });
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log(`two people, one number: ${passed} passed; database part skipped`); process.exit(failures.length ? 1 : 0);
  }
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
  globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
  const { query } = await import("@/lib/db/client");
  const { settleStoredSchedule } = await import("@/lib/rag/ingest");
  const { ensureEvidenceSchema } = await import("@/lib/documents/evidence");
  const { markConflicts } = await import("@/lib/documents/evidence-store");
  const { singaporeToday } = await import("@/lib/policies/record-when");
  const day = (n: number) => new Date(Date.parse(singaporeToday() + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
  await ensureEvidenceSchema();

  type Paper = { people: string[]; sum: number; from: number; to: number; linked?: string[]; hint?: true };
  const NUMBER = "HG-900-55";
  async function household() {
    const id = randomUUID(); let n = 0;
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household one number')", [id]);
    const members = new Map<string, string>();
    for (const [name, relationship] of [["Rosa Santos", "self"], ["Theo Santos", "spouse"]]) members.set(name, (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, relationship])).rows[0].id);
    const member = members.get("Rosa Santos")!;
    /** Read, compared and settled as intake does. */
    const upload = async (p: Paper) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,renewal_or_expiry_date,extracted_json,created_at)
        VALUES($1,$2,$3,'Heron Group Care','Example Mutual',$4,'Term Life',$5,$5,'ready','scan_clean',true,'certificate',95,$6,$7,$8::jsonb,now()+$9*interval '1 second')`,
        [pid, id, member, NUMBER, `${pid}.pdf`, day(p.from), day(p.to), JSON.stringify({ insuredPeople: p.people.map((name) => ({ name })) }), n++]);
      const text = ["Certificate of insurance", `Policy no. ${NUMBER}`, `Insured: ${p.people.join(", ")}`, `From ${day(p.from)} to ${day(p.to)}`, `Death benefit: S$${p.sum.toLocaleString("en-US")}`].join("\n");
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
      await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,'Death benefit','fixed',$3,'SGD',1,'Death benefit')", [id, pid, p.sum]);
      for (const [i, name] of p.people.entries()) await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name,matched_family_member_id) VALUES($1,$2,$3,$4)", [id, pid, name, members.get(p.linked?.[i] ?? "") ?? null]);
      for (const name of p.linked ?? []) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,$4)", [pid, members.get(name), id, p.hint ? "upload_hint" : "ai_name_match"]);
      await markConflicts(id, pid);
      await settleStoredSchedule(id, pid);
      return pid;
    };
    const current = async () => (await query<{ id: string }>("SELECT id::text FROM policies WHERE account_id=$1 AND lifecycle_state='active' AND superseded_at IS NULL ORDER BY created_at", [id])).rows.map((r) => r.id);
    const rows = async () => (await query<{ dup: string | null; note: string | null }>("SELECT duplicate_of_policy_id::text AS dup,conflict_note AS note FROM policy_benefits WHERE account_id=$1", [id])).rows;
    return { id, upload, current, rows };
  }
  const plain = (r: { dup: string | null; note: string | null }[]) => r.every((x) => !x.dup && !x.note);
  const rosa = ["Rosa Santos"], theo = ["Theo Santos"];

  await test("two people's certificates under one number, ending on different days: both stay, whichever comes first", async () => {
    const papers: Paper[] = [{ people: rosa, sum: 200000, from: -200, to: 95 }, { people: theo, sum: 120000, from: -200, to: 20 }];
    for (const [first, second] of [papers, [...papers].reverse()]) {
      const h = await household(), a = await h.upload(first), b = await h.upload(second);
      assert.deepEqual(await h.current(), [a, b]);
      assert.ok(plain(await h.rows()), JSON.stringify(await h.rows()));
    }
  });
  await test("equal amounts and one period: neither is a copy, and each keeps its rows", async () => {
    const h = await household(), all: string[] = [];
    for (const people of [rosa, theo, ["Ines Santos"]]) all.push(await h.upload({ people, sum: 30000, from: -200, to: 95 }));
    assert.deepEqual(await h.current(), all);
    assert.ok(plain(await h.rows()), JSON.stringify(await h.rows()));
  });
  await test("next year's schedule for another person does not wait, nor make this one an earlier schedule", async () => {
    const h = await household(), a = await h.upload({ people: rosa, sum: 30000, from: -340, to: 20 }), b = await h.upload({ people: theo, sum: 40000, from: 21, to: 386 });
    assert.deepEqual(await h.current(), [a, b]);
  });
  await test("one person's next schedule comes in when their own is gone, whatever another person's under that number does", async () => {
    const { bringInComing } = await import("@/lib/policies/coming-schedules");
    const h = await household(), own = await h.upload({ people: theo, sum: 30000, from: -340, to: 20 }), other = await h.upload({ people: rosa, sum: 30000, from: -200, to: 95 });
    const next = await h.upload({ people: theo, sum: 40000, from: 21, to: 386 });
    assert.deepEqual(await h.current(), [own, other], "Theo's next schedule waits behind Theo's own");
    assert.deepEqual(await bringInComing(h.id, settleStoredSchedule), []);
    await query("UPDATE policies SET superseded_at=now() WHERE id=$1", [own]);
    assert.deepEqual(await bringInComing(h.id, settleStoredSchedule), [next]);
    assert.deepEqual(await h.current(), [other, next]);
  });
  await test("a schedule still running for two people is not replaced by one person's; once it has ended, the renewal replaces it", async () => {
    const h = await household(), both = await h.upload({ people: [...rosa, ...theo], sum: 30000, from: -200, to: 95 }), one = await h.upload({ people: theo, sum: 30000, from: -10, to: 355 });
    assert.deepEqual(await h.current(), [both, one]);
    const g = await household();
    await g.upload({ people: [...rosa, ...theo], sum: 30000, from: -400, to: -36 });
    const next = await g.upload({ people: rosa, sum: 35000, from: -35, to: 330 });
    assert.deepEqual(await g.current(), [next]);
  });
  await test("a renewal that starts the day the older one ends replaces it, uploaded early or late", async () => {
    const { bringInComing } = await import("@/lib/policies/coming-schedules");
    const h = await household();
    await h.upload({ people: [...rosa, ...theo], sum: 30000, from: -365, to: 0 });
    const next = await h.upload({ people: rosa, sum: 35000, from: 0, to: 365 });
    assert.deepEqual(await h.current(), [next]);
    const g = await household(), both = await g.upload({ people: [...rosa, ...theo], sum: 30000, from: -345, to: 20 }), early = await g.upload({ people: rosa, sum: 35000, from: 20, to: 385 });
    assert.deepEqual(await g.current(), [both]);
    // Twenty days later: every date of the household moves back by twenty.
    await query("UPDATE policies SET effective_date=effective_date-20,renewal_or_expiry_date=renewal_or_expiry_date-20 WHERE account_id=$1", [g.id]);
    assert.deepEqual(await bringInComing(g.id, settleStoredSchedule, day(20)), [early]);
    assert.deepEqual(await g.current(), [early]);
  });
  await test("two that overlap both stay until the older one has ended; the daily run then lets the newer one replace it", async () => {
    const { settleEndedEverywhere } = await import("@/lib/policies/coming-schedules");
    const h = await household(), both = await h.upload({ people: [...rosa, ...theo], sum: 30000, from: -300, to: 10 }), one = await h.upload({ people: theo, sum: 30000, from: -5, to: 355 });
    const own = await household(), a = await own.upload({ people: rosa, sum: 30000, from: -300, to: 10 }), b = await own.upload({ people: theo, sum: 30000, from: -5, to: 355 });
    await settleEndedEverywhere(settleStoredSchedule);
    assert.deepEqual(await h.current(), [both, one]);
    for (const id of [both, a]) await query("UPDATE policies SET renewal_or_expiry_date=$2 WHERE id=$1", [id, day(-1)]);
    await settleEndedEverywhere(settleStoredSchedule);
    assert.deepEqual(await h.current(), [one]);
    assert.deepEqual(await own.current(), [a, b], "another person's paper is left alone");
  });
  await test("the family member a name is linked to goes before how it is spelled", async () => {
    const h = await household();
    await h.upload({ people: theo, linked: theo, sum: 30000, from: -400, to: -36 });
    const next = await h.upload({ people: ["Theodore Santos"], linked: theo, sum: 35000, from: -35, to: 330 });
    assert.deepEqual(await h.current(), [next]);
    // Both uploaded to Rosa's profile, and nobody of that name in the family: the choice at upload doesn't make them one person.
    const u = await household(), one = await u.upload({ people: ["Ines Santos"], linked: rosa, hint: true, sum: 30000, from: -300, to: 20 }), two = await u.upload({ people: ["Omar Santos"], linked: rosa, hint: true, sum: 30000, from: -300, to: 95 });
    assert.deepEqual(await u.current(), [one, two]);
    const g = await household(), a = await g.upload({ people: ["Daniel Santos"], sum: 30000, from: -300, to: 20 }), b = await g.upload({ people: ["Daniela Santos"], sum: 30000, from: -300, to: 95 });
    assert.deepEqual(await g.current(), [a, b]);
  });
  await test("a paper naming nobody is still compared with everybody's", async () => {
    const h = await household();
    for (const people of [rosa, theo]) await h.upload({ people, sum: 200000, from: -200, to: 95 });
    await h.upload({ people: [], sum: 150000, from: -200, to: 95 });
    assert.ok((await h.rows()).every((r) => /Conflicting statements/.test(r.note ?? "")));
  });
  await test("controls: a copy, a renewal under another printing of the name, one naming nobody, and one person's two amounts are as before", async () => {
    const h = await household(), a = await h.upload({ people: rosa, sum: 30000, from: -200, to: 95 });
    await h.upload({ people: ["SANTOS, ROSA"], sum: 30000, from: -200, to: 95 });
    assert.deepEqual(await h.current(), [a]);
    assert.equal((await h.rows()).filter((r) => r.dup === a).length, 1);
    for (const [before, after] of [[["Mdm Rosa Santos"], ["R. Santos"]], [[], rosa]]) {
      const g = await household();
      await g.upload({ people: before, sum: 30000, from: -400, to: -36 });
      const next = await g.upload({ people: after, sum: 35000, from: -35, to: 330 });
      assert.deepEqual(await g.current(), [next]);
    }
    const m = await household();
    for (const sum of [30000, 50000]) await m.upload({ people: rosa, sum, from: -200, to: 95 });
    assert.equal((await m.current()).length, 2);
    assert.ok((await m.rows()).every((r) => /Conflicting statements/.test(r.note ?? "")));
  });
  console.log(`two people, one number: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
