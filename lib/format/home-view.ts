/**
 * Which Home a household sees. The first-visit welcome ("Your portfolio is empty") is for a household with nothing on
 * file at all. Choosing one person who has nothing yet (a child just added, a spouse whose policy is not uploaded)
 * keeps the household's page: its cost, attention panel and the other people stay, and only that person's cover area
 * says nothing of theirs is on file, naming any policy a premium was already found for. Never "not covered". No I/O.
 */
export type HomeViewInput = {
  /** Documents linked to the chosen person (personal and reference). */
  personDocs: number;
  /** Each household member's linked-document count. */
  family: { policy_count?: number | null }[];
  /** Documents uploaded but not yet linked to anyone. */
  unclaimed: number;
  /** The chosen person's covered tiles, from any source: a shared certificate linked only to another member can still
   * cover them through the benefit table, so no linked document is not "nothing on file". */
  covered: number;
  /** The chosen person's counted premiums. */
  premiums: { product_name: string | null; insurer: string | null }[];
};
export type HomeView = { empty: boolean; personEmpty: boolean; paidFor: string[] };

export function homeView(v: HomeViewInput): HomeView {
  const householdDocs = v.family.reduce((n, m) => n + (m.policy_count ?? 0), 0) + v.unclaimed;
  const hasAnything = v.personDocs > 0 || householdDocs > 0 || v.covered > 0 || v.premiums.length > 0;
  const paidFor = [...new Set(v.premiums.map((p) => p.product_name ?? p.insurer).filter((n): n is string => !!n))];
  return { empty: !hasAnything, personEmpty: hasAnything && v.personDocs === 0 && v.covered === 0, paidFor };
}

/** One person's Home when nothing of theirs is shown but a document of theirs is on file and was not read: never "no
 * document is on file" (TE2 round 49 #3). `failed`: of `count`, those whose reading stopped (unreadable, locked); the rest
 * were read in part or stalled. `locked`: of `failed`, PDFs waiting only for their password, whose step is to enter it on
 * Documents, never a clearer copy (TE2, PR 1036). Null when none. */
export function personNotRead(name: string, count: number, failed: number, locked = 0, canManage = true, failedStepBelow = false): { title: string; step: string; locked: boolean } | null {
  if (!count) return null;
  const one = count === 1;
  if (locked >= count) return { locked: true,
    title: one ? `${name}’s document needs its password.` : `${count} of ${name}’s documents need their passwords.`,
    step: `${canManage ? "Enter" : "The household owner can enter"} ${one ? "it" : "them"} on Documents.` };
  const docs = one ? `${name}’s document` : `${count} of ${name}’s documents`;
  // `failedStepBelow`: on Home, each document that couldn't be read has its own step under "Needs your attention", from the
  // same advice Documents gives (a cut-off download is downloaded again, a damaged file replaced): a second, generic step
  // here would contradict it (TE2 round 123 #1).
  if (failedStepBelow && failed >= count) return { locked: false, title: `${docs} couldn’t be read.`, step: "" };
  return { locked: false, title: `${docs} ${failed >= count ? "couldn’t be read" : one ? "wasn’t fully read" : "weren’t fully read"}.`,
    step: `${canManage ? "Upload" : "The household owner can upload"} a clearer copy, or another policy schedule or certificate that names ${name}.` };
}

/** One person's empty Home while PDFs uploaded for no one wait for their password: whose they are can't be told until they
 * are read, so they may be this person's (TE2 round 76 #5). Never says they are. Null when none. */
export function lockedUnownedLine(name: string, locked: number, canManage = true): { text: string; step: string } | null {
  if (!(locked > 0)) return null;
  const one = locked === 1;
  return { text: `${one ? "One PDF" : `${locked} PDFs`} on file ${one ? "needs its password" : "need their passwords"}. ${one ? "It" : "They"} may be ${name}’s.`,
    step: `${canManage ? "Enter" : "The household owner can enter"} ${one ? "it" : "them"} on Documents.` };
}
