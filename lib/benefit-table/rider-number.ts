/** True when a rider's "rider of …" words already print the policy number ("policy no. CRL-77120"), so the cover line
 * names it once (TE2 round 36 #7). Letters and digits only, so "CRL 77120" and "CRL-77120" match; a short number (under
 * 4 characters) never counts, since it could sit inside other words. */
export function riderNamesNumber(riderOf: string | null | undefined, policyNumber: string | null | undefined): boolean {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const n = key(policyNumber ?? "").replace(/ /g, "");
  if (!riderOf || n.length < 4) return false;
  const words = key(riderOf).split(" ");
  // The number as a run of whole words ("crl 77120"), never part of a longer one ("crl 771201").
  for (let i = 0; i < words.length; i++) {
    let joined = "";
    for (let j = i; j < words.length && joined.length < n.length; j++) {
      joined += words[j];
      // "CRL-77120-01" is a different number: the run must not go on into more digits (TE2 #958).
      if (joined === n) return !/^\d/.test(words[j + 1] ?? "");
    }
  }
  return false;
}
