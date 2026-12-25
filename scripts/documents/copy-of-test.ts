/** A re-scan of a schedule already on file says it looks like a copy (TE2 round 56 #2: two identical Documents cards and
 * nothing said one was a copy). Same number, product, dates, premium and people: the later one points at the earlier.
 * Never for a different start, premium, person, product, document kind, or a document with no printed start. Made-up
 * data in a rolled-back transaction on a local disposable database; the wording and the route wiring are checked always.
 *   node --import tsx scripts/documents/copy-of-test.ts */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { COPIES_KEPT_SQL, COPY_OF_SQL, copiesKeptLine, copyOfLine } from "../../lib/documents/copy-of";

let passed = 0; const failures: string[] = [];
const test = async (name: string, fn: () => unknown) => { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

async function main() {
await test("the line names what matches and who can act", () => {
  const owner = copyOfLine(true), member = copyOfLine(false);
  assert.equal(owner.before + "Harbour Life" + owner.after, "Looks like a copy of the earlier Harbour Life: same policy number, dates and premium. If it is, delete this one.");
  assert.match(member.after, /The household owner can delete it/);
});
await test("the route sends it and Documents shows it", () => {
  assert.match(readFileSync("app/api/policies/route.ts", "utf8"), /\$\{COPY_OF_SQL\} AS copy_of/);
  assert.match(readFileSync("app/policies/page.tsx", "utf8"), /data-testid="copy-of"/);
  // The copy line asks the owner to act, so the card is never folded away and counts under "Needs a look" (TE2 round 87 #3).
  assert.match(readFileSync("app/policies/page.tsx", "utf8"), /function foldable\([^)]*\) \{\n(?:  \/\/[^\n]*\n)*  if \(policy\.copy_of && policy\.processing_status === "ready"\) return false;/);
});

await test("a schedule kept when the same one was uploaded again says so, with no file name (TE2 round 146 #2)", () => {
  assert.equal(copiesKeptLine(1), "This schedule was uploaded twice; only one is listed.");
  assert.equal(copiesKeptLine(2), "This schedule was uploaded 3 times; only one is listed.");
  assert.match(readFileSync("app/api/policies/route.ts", "utf8"), /\$\{COPIES_KEPT_SQL\} AS copies_kept/);
  assert.match(readFileSync("app/policies/page.tsx", "utf8"), /\{!!policy\.copies_kept && policy\.processing_status === "ready" && !processing && <p className="document-found" data-testid="copies-kept">\{copiesKeptLine\(policy\.copies_kept\)\}<\/p>\}/);
});

if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
  const { Client } = await import("pg");
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query("BEGIN");
  try {
    const account = randomUUID(), andres = randomUUID(), lia = randomUUID();
    await db.query(`INSERT INTO accounts(id,name) VALUES ($1,'Example Household')`, [account]);
    await db.query(`INSERT INTO family_members(id,account_id,display_name,relationship) VALUES ($1,$3,'Andres Dizon','self'),($2,$3,'Lia Dizon','child')`, [andres, lia, account]);
    let minute = 0;
    const doc = async (o: { premiumJson?: string; role?: string; number?: string | null; product?: string; start?: string | null; end?: string | null; amount?: string | null; currency?: string; people?: readonly string[] } = {}) => {
      const id = randomUUID();
      const premium = o.amount === null ? {} : { amount: Number(o.amount ?? "1200"), currency: o.currency ?? "USD", frequency: "Annual" };
      await db.query(`INSERT INTO policies(id,account_id,family_member_id,original_filename,storage_key,insurer,product_name,policy_number,document_role,effective_date,renewal_or_expiry_date,extracted_json,processing_status,processing_stage,quarantine_status,created_at,updated_at)
        VALUES ($1::uuid,$2,$3,'scan.pdf','k/'||$1::text,'Bayanihan Life (fictitious)',$4,$5,$6,$7,$8,$9,'ready','done','scan_clean',now()+($10||' minutes')::interval,now())`,
        [id, account, (o.people ?? [andres])[0], o.product ?? "Bayanihan Dollar Life", o.number === undefined ? "BL-88123" : o.number, o.role ?? "personal_schedule",
         o.start === undefined ? "2024-06-01" : o.start, o.end === undefined ? null : o.end, o.premiumJson ?? JSON.stringify({ premium }), String(minute++)]);
      for (const m of o.people ?? [andres]) await db.query(`INSERT INTO policy_members(policy_id,family_member_id,account_id) VALUES ($1,$2,$3)`, [id, m, account]);
      return id;
    };
    const copyOf = async (id: string) => (await db.query<{ copy_of: string | null }>(`SELECT ${COPY_OF_SQL} AS copy_of FROM policies p WHERE p.id=$1`, [id])).rows[0].copy_of;

    const first = await doc(), scan = await doc({ number: "BL 88123" });
    await test("a re-scan points at the earlier upload, never the other way", async () => {
      assert.equal(await copyOf(scan), first);
      assert.equal(await copyOf(first), null);
    });
    await test("never a copy", async () => {
      for (const [why, o] of [
        ["a different start (the next year's schedule)", { start: "2025-06-01" }], ["a different end", { end: "2030-06-01" }],
        ["a different premium", { amount: "1250" }], ["a different currency", { currency: "PHP" }], ["another person", { people: [lia] }],
        ["two people against one", { people: [andres, lia] }], ["another product under the number", { product: "Dollar Life Rider" }],
        ["a certificate, not a schedule", { role: "certificate" }], ["a receipt", { role: "premium_receipt" }],
      ] as const) assert.equal(await copyOf(await doc(o)), null, why);
    });
    await test("never without a printed start or a policy number", async () => {
      const a = await doc({ start: null, number: "NS-4410" }), b = await doc({ start: null, number: "NS-4410" });
      assert.equal(await copyOf(b), null, "no start: may be two years"); void a;
      await doc({ number: "ABC" });
      assert.equal(await copyOf(await doc({ number: "ABC" })), null, "a short number");
      // Critic on PR 1077: the line says "same premium", so a premium must be printed on both.
      await doc({ number: "NP-7710", amount: null });
      assert.equal(await copyOf(await doc({ number: "NP-7710", amount: null })), null, "no premium on either");
      // TE2 on PR 1077: as the reader stores it, a missing premium is {amount: null, ...} (jsonb null = null is true).
      const nullPremium = JSON.stringify({ premium: { amount: null, currency: null, frequency: null } });
      await doc({ number: "NP-7711", premiumJson: nullPremium });
      assert.equal(await copyOf(await doc({ number: "NP-7711", premiumJson: nullPremium })), null, "a stored null premium on both");
      // TE2 on PR 1077: amounts compare as numbers, so 1200 and 1200.00 are the same premium.
      const first = await doc({ number: "DC-7712", premiumJson: '{"premium":{"amount":1200,"currency":"USD","frequency":"Annual"}}' });
      assert.equal(await copyOf(await doc({ number: "DC-7712", premiumJson: '{"premium":{"amount":1200.00,"currency":"USD","frequency":"Annual"}}' })), first, "1200 and 1200.00");
    });
    await test("a deleted original is never pointed at", async () => {
      const gone = await doc({ number: "DL-55001" });
      await db.query(`UPDATE policies SET lifecycle_state='soft_deleted' WHERE id=$1`, [gone]);
      assert.equal(await copyOf(await doc({ number: "DL-55001" })), null);
      const old = await doc({ number: "SP-55002" });
      await db.query(`UPDATE policies SET superseded_at=now() WHERE id=$1`, [old]);
      assert.equal(await copyOf(await doc({ number: "SP-55002" })), null, "superseded");
    });
    await test("copies kept: counted from the kept schedule's note while each copy is still on file, never once deleted", async () => {
      const kept = await doc({ number: "CK-66001" }), copyA = await doc({ number: "CK-66001" }), copyB = await doc({ number: "CK-66001" });
      const keptOf = async (id: string) => (await db.query<{ n: number }>(`SELECT ${COPIES_KEPT_SQL} AS n FROM policies p WHERE p.id=$1`, [id])).rows[0].n;
      assert.equal(await keptOf(kept), 0, "no note: nothing said");
      await db.query(`UPDATE policies SET original_filename='term-again.pdf', superseded_at=now() WHERE id=$1`, [copyA]);
      await db.query(`UPDATE policies SET original_filename='term-third.pdf', superseded_at=now() WHERE id=$1`, [copyB]);
      await db.query(`UPDATE policies SET extracted_json=jsonb_set(extracted_json,'{documentNotes}',$2::jsonb) WHERE id=$1`,
        [kept, JSON.stringify(["“term-again.pdf” is a copy of this schedule.", "“term-third.pdf” is a copy of this schedule.", "“old.pdf” is an earlier schedule of this policy."])]);
      assert.equal(await keptOf(kept), 2);
      // The note names a file, not a policy: a set-aside paper of another policy with the same file name is not this
      // schedule's copy (Critic on PR 1356). The number is compared as printed, whatever its spacing or case.
      const stranger = await doc({ number: "ZZ-99001" });
      await db.query(`UPDATE policies SET original_filename='term-again.pdf', superseded_at=now() WHERE id=$1`, [stranger]);
      await db.query(`UPDATE policies SET policy_number='XX-00000' WHERE id=$1`, [copyA]);
      assert.equal(await keptOf(kept), 1, "the same file name on another policy's paper is not counted");
      await db.query(`UPDATE policies SET policy_number='ck 66001' WHERE id=$1`, [copyA]);
      assert.equal(await keptOf(kept), 2, "the same number, spaced and cased differently");
      await db.query(`UPDATE policies SET lifecycle_state='soft_deleted' WHERE id=$1`, [stranger]);
      await db.query(`UPDATE policies SET lifecycle_state='soft_deleted' WHERE id=$1`, [copyB]);
      assert.equal(await keptOf(kept), 1, "a deleted copy is not said");
      await db.query(`UPDATE policies SET superseded_at=NULL WHERE id=$1`, [copyA]);
      assert.equal(await keptOf(kept), 0, "a copy that is listed itself is not said");
      const other = await doc({ number: "CK-66002" });
      await db.query(`UPDATE policies SET extracted_json='{"documentNotes":"not a list"}'::jsonb WHERE id=$1`, [other]);
      assert.equal(await keptOf(other), 0, "notes that are not a list");
    });
  } finally {
    await db.query("ROLLBACK").catch(() => undefined);
    await db.end();
  }
} else console.log("(Postgres part skipped: set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");

if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`copy of: ${passed} passed`);
}
void main();
