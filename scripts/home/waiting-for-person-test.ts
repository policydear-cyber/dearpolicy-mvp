/** An empty person's Home counts only the waiting uploads that could be theirs (TE2 round 64 #4). Pure; no DB, no model. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { waitingForPerson } from "@/lib/home/waiting-for-person";

const family = [{ id: "fiadh" }, { id: "sean" }];
const docs = [{ upload_choice: "fiadh" }, { upload_choice: null }, { upload_choice: "removed-person" }, {}];
let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; void name; };
t("upload chosen for Fiadh is not on Seán's page", () => assert.equal(waitingForPerson([docs[0]], "sean", family), 0));
t("upload chosen for Fiadh is on Fiadh's page", () => assert.equal(waitingForPerson([docs[0]], "fiadh", family), 1));
t("upload chosen for no one, or someone no longer here, could be anyone's", () => assert.equal(waitingForPerson(docs.slice(1), "sean", family), 3));
t("mixed list on Seán's page", () => assert.equal(waitingForPerson(docs, "sean", family), 3));
t("Home passes the person's own count", () => assert.match(readFileSync("app/page.tsx", "utf8"), /waiting=\{isOwner\|\|role==="member"\?waitingForPerson\(data\?\.unclaimed\?\?\[\],active\?\.id,data\?\.family\?\?\[\]\):0\}/));
console.log(`waiting for person: ${passed} passed`);
