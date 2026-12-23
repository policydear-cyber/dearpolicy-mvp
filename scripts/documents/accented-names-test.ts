/**
 * TE2 round 77 #1: an insured person whose every name word has an accent or a non-Latin letter ("José Hernández García")
 * was dropped as "not a person" before matching, so his car applied to nobody and his family plan's premium counted only
 * for his wife. A name in any script is a name; labels, roles and numbers still are not.
 */
import assert from "node:assert/strict";
import { looksLikeActualPersonName } from "@/lib/documents/intelligence";

for (const name of ["José Hernández García", "José García", "Ángel Núñez", "Nguyễn Văn Đức", "Trần Thị Hồng", "Søren Østergård",
  "Ólafur Þórðarson", "Γιώργος Παπαδόπουλος", "Иван Петров", "François Lefèvre", "Zoë O’Brien", "Tan Mei Ling", "Rafael Oliveira"])
  assert.equal(looksLikeActualPersonName(name), true, name);
for (const label of ["Insured Person", "Spouse of José", "Policy 12345678", "José", "—— ——", "123 456"])
  assert.equal(looksLikeActualPersonName(label), false, label);
console.log("accented-names-test: pass");
