/** Life stages' line for a person whose read documents gave nothing to show (lib/policies/person-documents-read.ts). Pure. */
export function readButNoDatesLine(name: string, count: number): string {
  return count === 1
    ? `${name}’s document is on file, but no end, premium or maturity date in it could be confirmed yet.`
    : `${name}’s ${count} documents are on file, but no end, premium or maturity date in them could be confirmed yet.`;
}
