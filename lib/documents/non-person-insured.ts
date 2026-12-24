/** An insured that is not a person: a pet a pet policy covers ("Insured pet: Mochi (dog)", "Pet name: Biscuit", "Mochi,
 * Breed: Shiba Inu"). Its cover is the animal's, so it is never linked to a family member as that person's own cover: a dog's
 * vet fees once showed on Home as its owner's "Outpatient: Covered" (TE2 round 136 #1). Nothing here names an insurer, a
 * product or a market: only the words a page prints beside the name. */
const SPECIES = String.raw`dogs?|cats?|pupp(?:y|ies)|kittens?|pets?|canines?|felines?|rabbits?|birds?|parrots?|horses?|ponies|pony|hamsters?|guinea\s+pigs?|tortoises?|turtles?|ferrets?`;
/** The animal's kind as a tag of its own after the name, ending its segment: "Mochi (dog)", "Mochi - Dog", "Mochi, Dog",
 * "Mochi the dog". A species word that is part of a person's name ("Jane Bird", "Cat Tran") or of a role after it ("Sarah
 * Tan, Cat owner", "Dog walker") is no tag (Critic on #1331). */
const TAG = (kinds: string) => String.raw`\s*(?:\(\s*(?:the\s+)?(?:${kinds})\s*\)|(?:[-–,]|\bthe\b)\s*(?:the\s+)?(?:${kinds})(?=\s*(?:$|[,;.)]|\s{2,})))`;
const SPECIES_TAG = new RegExp(TAG(SPECIES.replace("pets?|", "")) + "\\s*$", "i");
/** A label that a page prints only for an animal: its species, breed or microchip, or "pet" as the label of the name. */
const ANIMAL_LABEL = /\b(?:insured\s+(?:pet|animal)|(?:pet|animal)(?:['’]s)?\s+name|name\s+of\s+(?:the\s+)?(?:pet|animal)|breed|species|microchip(?:\s+(?:no\.?|number))?)\b/i;

function escape(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

/** True when the insured `name` is an animal: its own words name a species, a species follows it ("Mochi (dog)"), an
 * animal-only label stands straight before it, or alone on the line above it. A person's line ("Policyholder: Sofia Fernandez") never does. */
export function nonPersonInsured(name: string, fullText: string): boolean {
  const n = name.trim();
  if (!n) return false;
  if (SPECIES_TAG.test(n)) return true;
  const words = n.replace(/\([^)]*\)/g, " ").trim();
  if (!words) return false;
  const re = new RegExp(String.raw`(?<![\p{L}])${escape(words).replace(/\s+/g, "\\s+")}(?![\p{L}])`, "iu");
  const lines = fullText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!re.test(lines[i])) continue;
    // The label straight before the name ("Pet name: Mochi"), never a label elsewhere on the line: "Policyholder: Sofia
    // Fernandez   Pet name: Mochi" keeps Sofia a person.
    if (new RegExp(ANIMAL_LABEL.source + String.raw`\s*[:\-–]?\s*` + re.source, "iu").test(lines[i]) || new RegExp(escape(words) + TAG(SPECIES.replace("pets?|", "")), "i").test(lines[i])) return true;
    // A label on its own line straight above the name ("Insured pet" / "Mochi").
    if (!lines[i].replace(re, "").trim() && i > 0 && ANIMAL_LABEL.test(lines[i - 1]) && lines[i - 1].trim().length <= 30) return true;
  }
  return false;
}
