/** A cover found only as a benefit of a car, travel or home policy: "Personal accident, driver: S$20,000" on a car policy.
 * It pays only for what that policy is about, yet Home left the kind out of the gaps as if the person held a plan of it
 * (TE2 round 176 #4). Home keeps the card and names the policy it was found in. Pure.
 *
 * Fails toward no words: a tile part tied to no document, or any document whose type is not only car, travel or home. */
import { planTileOf } from "@/lib/insurance";
import type { TileDocuments } from "@/lib/coverage/not-started";

const PLAN: Record<string, string> = { Motor: "car", Travel: "travel", Home: "home" };

/** By category, the kinds of policy ("car", "travel", "home") that hold every document behind its tile. */
export function partOfPlans(t: TileDocuments, types: ReadonlyMap<string, string | null>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [category, ids] of t.docs) {
    if (t.untied.has(category) || !ids.size) continue;
    const tiles = [...ids].map((id) => planTileOf(types.get(id)));
    if (tiles.some((x) => !x || x === category)) continue;
    out.set(category, [...new Set(tiles.map((x) => PLAN[x!]))].sort());
  }
  return out;
}

/** "a car policy", "car and travel policies". */
export const planWords = (kinds: readonly string[]) => kinds.length === 1 ? `a ${kinds[0]} policy` : `${kinds.slice(0, -1).join(", ")} and ${kinds.at(-1)} policies`;
