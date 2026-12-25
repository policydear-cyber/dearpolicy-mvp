const named = (names: readonly string[]) => names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "";
/** What Premiums says of policies linked to no one whose premium was read (lib/policies/unlinked-premiums.ts). Safe in the
 * browser: names only. */
export function unlinkedPremiumLine(names: readonly string[]): string {
  return `The premium for ${named(names)} is not counted here, because ${names.length === 1 ? "the policy is" : "the policies are"} not linked to anyone in the family yet.`;
}
