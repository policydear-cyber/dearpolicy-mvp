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

/** The XML with its tags and attributes under the usual prefixes. Its words are never changed. Exported for tests. */
export function usualPrefixes(xml: string): string {
  if (/<!--|<!\[CDATA\[/.test(xml)) xml = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>/g, (_all, words?: string) => (words ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));
  const renamed = new Map<string, string>();
  for (const m of xml.matchAll(/\sxmlns(?::([\w.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const usual = PREFIXES.find(([address]) => address.test(m[2] ?? m[3] ?? ""))?.[1];
    if (usual !== undefined && usual !== (m[1] ?? "")) renamed.set(m[1] ?? "", usual);
  }
  if (!renamed.size && !/<[^<>]*='/.test(xml)) return xml;
  const named = (prefix: string | undefined, name: string, tag: boolean) => {
    // An attribute with no prefix has no kind of its own: only a tag takes the file's unnamed kind.
    const usual = prefix === undefined && !tag ? undefined : renamed.get(prefix ?? "");
    return usual === undefined ? (prefix === undefined ? name : `${prefix}:${name}`) : usual ? `${usual}:${name}` : name;
  };
  return xml.replace(/<(\/?)(?:([\w.-]+):)?([\w.-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)(\s*\/?)>/g, (_all, slash: string, prefix: string | undefined, name: string, attrs: string, end: string) =>
    `<${slash}${named(prefix, name, true)}${attrs.replace(/(\s+)(?:([\w.-]+):)?([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (all: string, space: string, p: string | undefined, n: string, double?: string, single?: string) =>
      p === "xmlns" || (!p && n === "xmlns") ? all : `${space}${named(p, n, false)}="${double ?? single!.replace(/"/g, "&quot;")}"`)}${end}>`);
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
