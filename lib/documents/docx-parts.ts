/** The parts of a Word file under the names and prefixes this app reads them by.
 * A .docx is a zip of XML files. Word itself calls the main one word/document.xml and writes its tags as <w:p>, but
 * neither is fixed: Word on the web saves some files as word/document2.xml, and other programs write the same tags as
 * <ns0:p> or with no prefix at all. Such a file was refused as damaged, or read without its tables, so an amount no
 * longer stood beside its benefit. */
type Zip = { file(name: string): { async(type: "nodebuffer"): Promise<Buffer> } | null };

/** The main document as a zip lists it: word/document.xml, or numbered. */
export const MAIN_PART = /word\/document\d{0,4}\.xml(?!\.rels)/;

/** What each kind of tag is called here, by the end of the address that names the kind. */
const PREFIXES: [RegExp, string][] = [
  [/\/wordprocessingml\/(?:2006\/)?main$/, "w"],
  [/\/officeDocument\/(?:2006\/)?relationships$/, "r"],
  [/\/markup-compatibility\/2006$/, "mc"],
  [/\/drawingml\/(?:2006\/)?main$/, "a"],
  [/\/drawingml\/(?:2006\/)?picture$/, "pic"],
  [/\/drawingml\/(?:2006\/)?wordprocessingDrawing$/, "wp"],
  [/^urn:schemas-microsoft-com:vml$/, "v"],
  [/\/package\/2006\/relationships$/, ""],
];

/** A part's text, whatever its encoding. */
function xmlText(bytes: Buffer): string {
  const [a, b] = bytes;
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  return bytes.toString("utf8").replace(/^\ufeff/, "");
}

/** Comments left out, and words marked as plain characters (<![CDATA[...]]>) written as ordinary ones. In one pass: one that never
 * closes is left as it is, with everything after it. */
function plainCharacters(xml: string): string {
  const out: string[] = [];
  let at = 0;
  for (const m of xml.matchAll(/<!--|<!\[CDATA\[/g)) {
    if (m.index < at) continue; // inside the one before it
    const from = m.index + m[0].length, close = m[0] === "<!--" ? "-->" : "]]>", end = xml.indexOf(close, from);
    if (end < 0) break;
    out.push(xml.slice(at, m.index));
    if (close === "]]>") out.push(xml.slice(from, end).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));
    at = end + close.length;
  }
  return at ? out.join("") + xml.slice(at) : xml;
}

const ADDRESS = /\sxmlns(?::([\w.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** The XML with its tags and attributes under the usual prefixes. Its words are never changed. A prefix means what the nearest tag
 * around it says: a file with no prefixes gives a picture inside it another unnamed kind of its own. Exported for tests. */
export function usualPrefixes(given: string): string {
  const xml = plainCharacters(given), usualOf = (address: string) => PREFIXES.find(([end]) => end.test(address))?.[1];
  let other = false;
  for (const m of xml.matchAll(ADDRESS)) { const usual = usualOf(m[2] ?? m[3] ?? ""); if (usual !== undefined && usual !== (m[1] ?? "")) other = true; }
  if (!other && !/<[^<>]*='/.test(xml)) return xml;
  let kinds = new Map<string, string | undefined>();
  const around: (typeof kinds)[] = [];
  const named = (within: typeof kinds, prefix: string | undefined, name: string, tag: boolean) => {
    // An attribute with no prefix has no kind of its own: only a tag takes the file's unnamed kind.
    const usual = prefix === undefined && !tag ? undefined : within.get(prefix ?? "");
    return usual === undefined ? (prefix === undefined ? name : `${prefix}:${name}`) : usual ? `${usual}:${name}` : name;
  };
  return xml.replace(/<(\/?)(?:([\w.-]+):)?([\w.-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)(\s*\/?)>/g, (_all, slash: string, prefix: string | undefined, name: string, attrs: string, end: string) => {
    if (slash) { const tag = `</${named(kinds, prefix, name, true)}${end}>`; kinds = around.pop() ?? kinds; return tag; }
    let within = kinds;
    if (attrs.includes("xmlns")) { within = new Map(kinds); for (const m of attrs.matchAll(ADDRESS)) within.set(m[1] ?? "", usualOf(m[2] ?? m[3] ?? "")); }
    if (!end.includes("/")) { around.push(kinds); kinds = within; }
    return `<${named(within, prefix, name, true)}${attrs.replace(/(\s+)(?:([\w.-]+):)?([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (all: string, space: string, p: string | undefined, n: string, double?: string, single?: string) =>
      p === "xmlns" || (!p && n === "xmlns") ? all : `${space}${named(within, p, n, false)}="${double ?? single!.replace(/"/g, "&quot;")}"`)}${end}>`;
  });
}

/** Reads a Word file's parts by their usual names ("word/document.xml"); null for a part the file does not have. */
export async function docxParts(zip: Zip): Promise<(name: string) => Promise<string | null>> {
  const raw = async (name: string) => { const file = zip.file(name); return file ? usualPrefixes(xmlText(await file.async("nodebuffer"))) : null; };
  let main = "document.xml";
  for (const m of ((await raw("_rels/.rels")) ?? "").matchAll(/<Relationship\b[^>]*>/g)) {
    const target = /\bTarget="\/?(?:\.\/)?word\/([^"/]+)"/.exec(m[0])?.[1];
    if (target && /\bType="[^"]*\/officeDocument"/.test(m[0]) && zip.file(`word/${target}`)) main = target;
  }
  return (name) => raw(name === "word/document.xml" ? `word/${main}` : name === "word/_rels/document.xml.rels" ? `word/_rels/${main}.rels` : name);
}
