/** A premium paid neither monthly nor yearly shows the figure printed for each payment (TE2 round 65). Pure; no DB, no model. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { eachPaymentPeriod } from "@/lib/format/premium-each-payment";

let passed = 0;
const t = (fn: () => void) => { fn(); passed++; };
t(() => assert.equal(eachPaymentPeriod({ total: 38.4, annual: 998.4 }), "a fortnight"));
t(() => assert.equal(eachPaymentPeriod({ total: 46.2, annual: 1201.2 }), "a fortnight"));
t(() => assert.equal(eachPaymentPeriod({ total: 12.5, annual: 650 }), "a week"));
t(() => assert.equal(eachPaymentPeriod({ total: 300, annual: 1200 }), "a quarter"));
t(() => assert.equal(eachPaymentPeriod({ total: 600, annual: 1200 }), "every six months"));
t(() => assert.equal(eachPaymentPeriod({ total: 100, annual: 1200 }), null, "monthly keeps /mo"));
t(() => assert.equal(eachPaymentPeriod({ total: 1200, annual: 1200 }), null, "yearly keeps /mo and / year"));
t(() => assert.equal(eachPaymentPeriod({ total: 0, annual: 0 }), null));
t(() => assert.equal(eachPaymentPeriod({ total: 37, annual: 998.4 }), null, "figures that do not divide into a period"));
const page = readFileSync("app/records/page.tsx", "utf8");
t(() => assert.match(page, /eachPaymentPeriod\(item\)\?<><strong>\{rowMoney\(item,item\.total,item\.annual\)\(item\.total\)\}<small> \{eachPaymentPeriod\(item\)\}<\/small><\/strong><span>\{rowMoney\(item,item\.total,item\.annual\)\(item\.annual\)\} \/ year<\/span><\/>/));
t(() => assert.ok(page.includes("Premiums not paid monthly are spread over 12 months in the monthly total.")));
console.log(`premium each payment: ${passed} passed`);
