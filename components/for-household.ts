/** The address of a change, naming the household this page shows. The server refuses it if another one is open now, in
 * another tab for example (lib/household/shown-household.ts); without a name it acts on the one that is open. */
export const forHousehold = (path: string, shown: string | null | undefined): string => (shown ? `${path}?household=${encodeURIComponent(shown)}` : path);
