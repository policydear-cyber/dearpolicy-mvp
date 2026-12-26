/** Searching a household's pages for a phrase finds exactly what the plain search finds (lib/db/page-search.ts).
 * Made-up pages; the database part runs only against a disposable local PostgreSQL. No model call.
 *   npm run -s db:page-search-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { documentsSaying, widened } from "@/lib/db/page-search";
import { PRINTED_END_SQL } from "@/lib/policies/printed-ended";

const constant = (file: string, name: string) => {
  const m = new RegExp(`const ${name} = (String\\.raw\`[^\`]*\`|"[^\\n]*");`).exec(readFileSync(file, "utf8"));
  assert.ok(m, `${name} is in ${file}`);
  return m[1].startsWith("String.raw") ? m[1].slice(11, -1) : JSON.parse(m[1]) as string;
};
const PHRASES: Record<string, string> = { PRINTED_END_SQL, PERSON_END_SQL: constant("lib/policies/person-cover-end.ts", "PERSON_END_SQL"),
  ...Object.fromEntries(["PAID_UP_PAGE", "PREMIUM_POINTER", "PAYER_WORD", "ROLE_PREMIUM"].map((n) => [n, constant("lib/policies/premium-summary.ts", n)])) };
const far = (n: number) => "x".repeat(n);
/** Each page is a document of its own; the gaps sit on both sides of each phrase's limit. */
const PAGES = ["This policy has ended.", "Your plan has matured.", "MATURITY BENEFIT", `The policy ${far(50)} terminated`, `The policy ${far(80)} terminated`, "The policy. It was terminated", "The policy\nwas then\nterminated",
  `Cover ${far(100)} ended`, `Cover ${far(130)} ended`, "You are no longer covered.", "Paid-up policy", `Premiums ${far(10)} fully paid`, `Premiums ${far(30)} fully paid`, "Premiums\nfully paid", `Premium ${far(40)} age 65`, `Premium ${far(60)} age 65`,
  "Premium: see page 3", `Premium ${far(70)} see page 3`, "Premium\nsee page 3", "Paid by your employer", "An employee's own premium", "The policyholder's points", "Nothing of the kind is said here.", ""];

async function main() {
  // Pure: only the counted stretches change, whichever way the newline is written.
  assert.equal(widened("policy[^.]{0,60}ended|premium[^\\n]{0,60}page|a[^\n]{0,20}b"), "policy[^.]*ended|premium[^\\n]*page|a[^\n]*b");
  assert.equal(widened("[0-9]{1,3}[[:space:]]+(days|months)"), "[0-9]{1,3}[[:space:]]+(days|months)");
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) { console.log("page search: pure part passed; database part skipped"); return; }
  const { query } = await import("@/lib/db/client");
  const account = randomUUID(), other = randomUUID();
  try {
    const person: Record<string, string> = {};
    for (const a of [account, other]) {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household page search')", [a]);
      person[a] = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Idris Vale','self') RETURNING id", [a])).rows[0].id;
    }
    const add = async (a: string, pages: string[]) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,original_filename,storage_key,processing_status,quarantine_status,file_hash) VALUES($1,$2,$3,'Wren Plan',$4,$4,'ready','scan_clean',$5)`, [id, a, person[a], `${id}.pdf`, `sha256:${id}`]);
      for (const [i, text] of pages.entries()) await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,$3,$4)", [a, id, i + 1, text]);
      return id;
    };
    for (const p of PAGES) await add(account, [p]);
    // Said on a late page only, and on two pages: found once either way.
    const late = await add(account, ["Contents", "Definitions", "This policy has ended."]), twice = await add(account, ["This policy has ended.", "This policy has ended."]);
    const elsewhere = await add(other, ["This policy has ended."]);
    for (const [name, phrase] of Object.entries(PHRASES)) {
      const plain = (await query<{ id: string }>("SELECT DISTINCT policy_id::text AS id FROM policy_pages WHERE account_id=$1 AND text ~* $2 ORDER BY 1", [account, phrase])).rows.map((x) => x.id);
      const found = (await query<{ id: string }>(`SELECT x.id::text AS id FROM (${documentsSaying(2)}) x ORDER BY 1`, [account, widened(phrase), phrase])).rows.map((x) => x.id);
      assert.deepEqual(found, plain, name);
      assert.ok(found.length > 0 && found.length < PAGES.length, `${name} finds some pages and not all (${found.length})`);
      if (name === "PRINTED_END_SQL") assert.ok(found.includes(late) && found.filter((x) => x === twice).length === 1 && !found.includes(elsewhere));
    }
    console.log(`page search: ${Object.keys(PHRASES).length} phrases find the same documents; database part ran`);
  } finally {
    await query("DELETE FROM accounts WHERE id=ANY($1::uuid[])", [[account, other]]);
  }
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
