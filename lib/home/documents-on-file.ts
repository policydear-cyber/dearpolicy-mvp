// Home's "no cover card yet" line names whose documents are on file: the owner on their own Home is "you", anyone else
// "they" (TE2 new-household round 22: the owner's own Home said "Their document is on file").
export function documentsOnFile(count: number, viewerIsPerson: boolean): string {
  const whose = viewerIsPerson ? "Your" : "Their";
  return count === 1 ? whose + " document is" : whose + " " + count + " documents are";
}

// Home's line for a person whose only papers are not policies (a claim letter, a receipt, a renewal notice): says so once,
// and only the owner is asked to upload (members cannot; TE2 PR 1082).
export function notAPolicyLine(name: string, count: number, viewerIsPerson: boolean, canUpload: boolean): { text: string; upload: string | null } {
  const owner = viewerIsPerson ? "your" : name + "\u2019s";
  const first = count === 1
    ? (viewerIsPerson ? "Your" : name + "\u2019s") + " only document is not a policy schedule or certificate."
    : "None of " + owner + " " + count + " documents is a policy schedule or certificate.";
  return canUpload
    ? { text: first + " ", upload: "Upload one to see what covers " + (viewerIsPerson ? "you" : "them") + "." }
    : { text: first + " The household owner can upload a policy schedule or certificate.", upload: null };
}
