import { withoutLeadingHonorific } from "@/lib/family/honorific";
import { shownInsurer } from "@/lib/policies/insurer-name";
/** How DearPolicy names a document for a household, everywhere it is shown: in sentences, on the Documents page and in
 * citations. Pure (no db, no server imports) so client components can use it; lib/policies/inventory.ts re-exports it. */
import { maskIdentityText } from "@/lib/chat/identity-numbers";

/** Falls back to a readable label when a document has no extracted product
 * name yet -- a raw filename like "dps.pdf" or
 * "careshield_life_welcome_booklet_for_1980_2026.pdf" reads as broken when it
 * shows up inline in a sentence ("Upload the latest receipt for ... dps.pdf"),
 * so this turns separators (and, in a name with none, case boundaries) into spaces and title-cases a
 * name that was all lowercase (snake_case/kebab-case filenames), while
 * leaving deliberate casing (acronyms, PascalCase) alone. */
export function prettifyFilename(filename:string):string {
  const base=filename.replace(/\.[a-zA-Z0-9]{1,5}$/,"");
  // Case boundaries become spaces only in a name with no separator of its own ("HealthGuardBooklet"): a name a person
  // already spaced keeps every word as typed, so a brand written as one word ("NovaFlexiSave Protection Plus") is not split.
  const separated=/[\s_\-]/.test(base);
  const words=base.replace(/[_\-]+/g," ");
  const spaced=(separated?words:words.replace(/([a-z0-9])([A-Z])/g,"$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g,"$1 $2")).replace(/\s+/g," ").trim();
  if(!spaced)return filename;
  if(spaced===spaced.toLowerCase())return spaced.replace(/\b\w/g,c=>c.toUpperCase());
  return spaced;
}

// A word a device, scanner or app puts in a file name, never a document's own name (with any number run on: "Document1",
// "WA0001"); months and times are how such names are dated ("Adobe Scan 28 Oct 2026", "... at 10.15.32").
const MACHINE_WORD=/^(?:output|scan(?:ned|ner)?|camscanner|cam|img|image|vid|mvimg|dsc|dscn|dcim|pxl|photo|pic|picture|whatsapp|whats|app|adobe|microsoft|chrome|gmail|safari|ios|android|edited|word|document|doc|docs|file|download|attachment|copy|page|untitled|screenshot|screen|shot|print|final|new|pdf|wa|at|of|am|pm|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\d*$/i;
// A UUID, whatever its first part holds ("fbdcaeef-1234-4abc-8def-0123456789ab").
const UUID=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** A file name a device or system made up ("817d6e8b-874f-4527-a45d-05e03adaf14c.pdf", "output_202609281146053.pdf",
 * "IMG_2041.jpg", "WhatsApp Image 2026-10-01 at 10.15.32.jpeg"): once its UUIDs, numbers, hex codes and device words are
 * taken out, no word of two letters is left. Letters of any script count ("保险单.pdf", "Bảo hiểm.pdf", "My CI.pdf" are
 * names a person chose, TE P159 F1). */
export function isMachineFilename(filename:string):boolean {
  const base=filename.replace(/\.[a-zA-Z0-9]{1,5}$/,"").replace(UUID," ");
  return !base.split(/[^\p{L}\p{M}\p{N}]+/u).some(token=>!!token&&!/^\p{N}+$/u.test(token)&&!(/\d/.test(token)&&/^[0-9a-f]+$/i.test(token))&&!/^[A-Za-z]{0,3}\d+$/.test(token)&&!MACHINE_WORD.test(token)&&(token.match(/\p{L}/gu)??[]).length>=2);
}
/** An insurer's name without its company form ("AIA Singapore Private Limited" -> "AIA Singapore", "FWD Singapore Pte. Ltd." -> "FWD Singapore").
 * A form is a word of its own, after a space, comma or "(": "Tesco" and "Zinc" keep their letters (TE P159 F3). */
export function insurerShortName(insurer:string):string {
  let name=insurer.trim(),before="";
  while(name!==before){before=name;name=name.replace(/(?:^|[\s,&]+)\(?(?:pte|pty|private|pvt|sdn|ltd|limited|berhad|bhd|plc|inc|llc|co|company)\.?\)?$/i,"").trim();}
  return name||insurer.trim();
}
/** What a document is, in words, from its role ("policy_wording" -> "policy wording"). */
function documentKind(role:string|null|undefined):string {
  switch(role){
    case "personal_schedule":case "schedule":return "policy schedule";
    case "insurer_letter":return "letter";
    case null:case undefined:case "":case "unknown":return "document";
    default:return role.replace(/_/g," ");
  }
}
/** The name a sentence gives a document ("The total leaves out ..."): its product name; else its file name, made readable,
 * when the file name is one a person chose; else what it is, by insurer and kind ("Singlife policy wording"). A made-up
 * file name ("817d6e8b 874f 4527 ...", "Output 202609281146053") reads as broken in a sentence (Home premium note, 28 Oct). */
export function documentName(doc:{product_name:string|null;original_filename:string;insurer?:string|null;document_role?:string|null;policy_number?:string|null}):string {
  const product=doc.product_name?.trim();
  // A system's code stored as the product ("SGGRP_COI_APP", from a PDF's own title) is not a name a person reads: one word
  // joined by underscores. The document is then named as if it had none (re-upload check, 10 Nov).
  if(product&&!isCodeName(product)&&!isPaperTypeName(product))return product;
  // A paper-type product ("Certificate of Insurance") goes straight to the insurer and kind: its file name ("cert.pdf") is
  // no better a name, and a file name is never shown when the document says what it is (TE2 on #1318).
  const paperOnly=!!product&&isPaperTypeName(product);
  // An ID number in the file name is masked before the name is made readable: spacing splits it ("S7712345D" ->
  // "S7712345 D") into a shape no mask knows (TE pr181 F2).
  if(!paperOnly&&!isMachineFilename(doc.original_filename)&&!upperCode(doc.original_filename.replace(/\.[a-zA-Z0-9]{1,5}$/,""))&&!isCodeName(prettifyFilename(doc.original_filename)))return prettifyFilename(maskIdentityText(doc.original_filename));
  // A paper-type product still says what kind of paper it is: with no role stored, "Certificate" is "Testlife certificate",
  // never the vaguer "Testlife document" (benefit-table chat-test after #1318).
  // A paper that calls itself a cover note is named one whatever role it was filed under: it is temporary cover, and no
  // stored role says so. Filed as a schedule it read "Osprey General policy schedule" (TE2 on #1374).
  const roleKind=documentKind(doc.document_role),paperKind=paperOnly?paperTypeKind(product!):null,kind=paperKind==="cover note"||(roleKind==="document"&&paperKind)?paperKind:roleKind,insurer=shownInsurer(doc.insurer)?insurerShortName(shownInsurer(doc.insurer)!):"";
  // Two policies named by insurer and kind alone are told apart by their numbers, whatever other documents are named with
  // them: code groups and matches documents by name (who is covered, which card's policy, a premium notice's plan), and
  // the same document gets the same name everywhere (Critic R285 H1, TE P159 G3).
  const number=normalizedIdentifier(doc.policy_number),ending=/\d/.test(number)?number.slice(-4):"";
  return (insurer?`${insurer} ${kind}`:kind.charAt(0).toUpperCase()+kind.slice(1))+(ending?` (ending ${ending})`:"");
}

/** Each listed document's name, told apart where two in the same list read the same ("Term 20" schedule and "Term 20"
 * endorsement): by what each is ("Term 20 (endorsement)"), and only where two of one kind still share it by their place
 * in the list ("Term 20 (policy schedule 1 of 2)"). A list naming one title twice reads as a mistake (TE2 r52 #3). Names
 * that are already different are left exactly as documentName gives them. */
export function distinctDocumentNames<D extends {id:string;file:Parameters<typeof documentName>[0]}>(docs:readonly D[]):Map<string,string>{
  const groups=new Map<string,D[]>();
  for(const d of docs){const n=documentName(d.file);groups.set(n,[...(groups.get(n)??[]),d]);}
  const out=new Map<string,string>();
  for(const [name,same] of groups){
    if(same.length<2){out.set(same[0].id,name);continue;}
    for(const d of same){
      const kind=documentKind(d.file.document_role),sameKind=same.filter(x=>documentKind(x.file.document_role)===kind);
      // Two of one kind that print different policy numbers are two policies, never "1 of 2" of one: each is told by its
      // number's ending, when every one of them prints one and the endings differ (TE2 round 102: a PA schedule and a trip
      // schedule, both "Larkspur Shield", read as two schedules of one policy).
      const endingOf=(x:D)=>{const n=normalizedIdentifier(x.file.policy_number);return /\d/.test(n)?n.slice(-4):"";};
      const endings=sameKind.map(endingOf),byNumber=sameKind.length>1&&endings.every(Boolean)&&new Set(endings).size===endings.length
        &&new Set(sameKind.map(x=>normalizedIdentifier(x.file.policy_number))).size===sameKind.length;
      out.set(d.id,`${name} (${kind}${sameKind.length<2?"":byNumber?`, ending ${endingOf(d)}`:` ${sameKind.indexOf(d)+1} of ${sameKind.length}`})`);
    }
  }
  return out;
}

/** An all-capitals underscore name ("SGGRP_COI_APP", "POL_SCHED_V2"): a system code, where "HSBC_Life_2025" is a chosen name. */
function upperCode(base:string):boolean {return isCodeName(base)&&!/\p{Ll}/u.test(base);}

/** A code a system gives a file or template ("SGGRP_COI_APP", "POL_SCHED_V2"), not a name a person reads: no space, and its
 * words joined by underscores. */
/** A stored product that only names the kind of paper ("Certificate of Insurance", "Policy Schedule"): the reader took the
 * page's heading for the product. It is no name a household knows the cover by, so the document is named as if it had
 * none, and a policy takes the scheme's name from its own related papers where one is plain (live check 24 Dec: a group
 * certificate shown as "Certificate of Insurance" on Documents and in Premiums' "Not counted in the total"). */
export function isPaperTypeName(name:string|null|undefined):boolean {
  return /^(?:(?:the|your)\s+)?(?:certificate(?:\s+of\s+(?:insurance|cover(?:age)?))?|insurance\s+certificate|(?:policy\s+)?schedule(?:\s+of\s+(?:insurance|benefits))?|policy\s+(?:document|contract|certificate)|cover\s+note|policy)$/i.test(String(name??"").trim().replace(/\s+/g," "));
}
/** The kind of paper a paper-type product names, in a sentence's words: "certificate", "policy schedule", "cover note";
 * "policy" for the rest ("Policy", "Policy Document", "Policy Contract"). Only for a name isPaperTypeName accepts. */
export function paperTypeKind(name:string):string {
  return /certificate/i.test(name)?"certificate":/schedule/i.test(name)?"policy schedule":/cover\s+note/i.test(name)?"cover note":"policy";
}
export function isCodeName(name:string):boolean {
  const t=name.trim();
  if(!/\s/.test(t)&&/_/.test(t))return true;
  // A lone short Latin abbreviation with no vowel ("Dps", "Hsbc"; never an all-capitals one such as FWD, HSBC or CPF, a brand or scheme a household knows, and never another script, whose names have none of a, e, i, o, u, y): a stored shorthand, not a name a household would call the
  // document. The plain label (insurer and kind) is used instead (Live tester, 26 Nov: "Dps was read").
  if(/^[A-Za-z]{2,5}$/.test(t)&&!/[aeiouyAEIOUY]/.test(t)&&t!==t.toUpperCase())return true;
  // A filing reference ("1105 CD-594 COI_SAF"): two or more number-bearing parts and no word of four letters or more.
  const tokens=t.split(/[\s_\-]+/).filter(Boolean);
  return tokens.filter(w=>/\d/.test(w)).length>=2&&!tokens.some(w=>/^\p{L}{4,}$/u.test(w));
}

/** A policy or group number with only its letters and digits, upper-cased, for comparing. */
export function normalizedIdentifier(value:string|null|undefined){return (value??"").toUpperCase().replace(/[^A-Z0-9]/g,"");}

/** The title of a document's card on the Documents page: the same name a sentence gives it, whatever the document's
 * reading state (queued, reading, failed), so "817d6e8b-....pdf" or "output_2026....pdf" is never a card's title. A row
 * the API sends without a file name still gets a name. The file name itself stays visible as the card's small line. */
export function documentCardTitle(doc:{product_name:string|null;original_filename:string|null;insurer?:string|null;document_role?:string|null;policy_number?:string|null}):string {
  return documentName({...doc,original_filename:doc.original_filename??""});
}

/** The title a source line or a document check uses: the product name, unless it is a filing or system code, then the plain label. */
export function sourceTitle(doc:{product_name:string|null;original_filename?:string|null;insurer?:string|null;document_role?:string|null;policy_number?:string|null}):string {
  const product=doc.product_name?.trim();
  if(product&&!isCodeName(product))return product;
  return documentName({product_name:null,original_filename:doc.original_filename??"",insurer:doc.insurer,document_role:doc.document_role,policy_number:doc.policy_number});
}

/** Two spellings of one name: the same letters and numbers in the same order, whatever the case, spacing or punctuation
 * ("Tan Yi Chuen, Desmond" and "Tan Yi Chuen Desmond"). A name printed as a document prints it and a person's name in the
 * household are then shown once, not as "Name (Name)" (Live tester 28 Nov). Words in another order are different names. */
export function sameName(a:string,b:string):boolean {
  const key=(n:string)=>n.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).join(" ");
  const x=key(a);
  return x!==""&&x===key(b);
}

/** How a name printed in a document is shown once it is matched to someone in the household: when it is that person's own
 * name in another spelling ("ONG PEI LIN CHARMAINE", "Tan yi chuen desmond"), the name the household saved, so one person
 * reads the same on every document; any other printed name (a fuller name, a different one, no match) stays as printed. */
export function shownMatchedName(printed:string,memberName:string|null|undefined):string {
  const saved=memberName?.trim();
  // A courtesy title before it ("Mr. Rohan Mehta") is not part of the name (TE2 round 69 #4).
  return saved&&(sameName(saved,printed)||sameName(saved,withoutLeadingHonorific(printed)))?saved:printed;
}
