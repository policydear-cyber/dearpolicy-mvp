// Home's "no cover card yet" line names whose documents are on file: the owner on their own Home is "you", anyone else
// "they" (TE2 new-household round 22: the owner's own Home said "Their document is on file").
export function documentsOnFile(count: number, viewerIsPerson: boolean): string {
  const whose = viewerIsPerson ? "Your" : "Their";
  return count === 1 ? whose + " document is" : whose + " " + count + " documents are";
}
