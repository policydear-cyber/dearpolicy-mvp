/** A document of a kind DearPolicy does not read, named for what it is, with the step that gets it in: the household
 * was told "Archives are not accepted" for a spreadsheet, and "That file format is not supported" for an older Word file. */
export const OTHER_KIND_MESSAGES = {
  excel: "This is an Excel spreadsheet, which DearPolicy can't read. Open it and save or print it as a PDF, then upload that.",
  powerpoint: "This is a PowerPoint file, which DearPolicy can't read. Open it and save it as a PDF, then upload that.",
  opendocument: "This is an OpenDocument file, which DearPolicy can't read. Open it and save it as a PDF or a Word (.docx) file, then upload that.",
  oldOffice: "This file is in an older Word, Excel or PowerPoint format (.doc, .xls or .ppt), which DearPolicy can't read. Open it and save it as a PDF, or a Word file as .docx, then upload that.",
  lockedOffice: "This Word, Excel or PowerPoint file is locked with a password. Open it with the password and save it as a PDF, or remove the password and save a Word file again as .docx, then upload that.",
  rtf: "This is a rich text (.rtf) file, which DearPolicy can't read. Open it and save it as a PDF or a Word (.docx) file, then upload that.",
  webPage: "This is a saved web page, which DearPolicy can't read. Open it in your browser and print it to PDF, then upload that.",
} as const;

/** The same answer from the file's name or declared type alone, for the upload page, which refuses a file of another
 * kind before it is sent: the household saw only "That file type can't be read" (Test engineer on #1398). Null for a
 * kind with no message of its own. The server still decides by the file's contents. */
const BY_ENDING: [RegExp, keyof typeof OTHER_KIND_MESSAGES][] = [
  [/\.(?:xlsx|xlsm|xltx|xlsb)$/i, "excel"],
  [/\.(?:pptx|ppsx|potx)$/i, "powerpoint"],
  [/\.(?:odt|ods|odp)$/i, "opendocument"],
  [/\.(?:doc|dot|xls|ppt|pps)$/i, "oldOffice"],
  [/\.rtf$/i, "rtf"],
  [/\.(?:html?|mhtml?|xhtml)$/i, "webPage"],
];
const BY_TYPE: [RegExp, keyof typeof OTHER_KIND_MESSAGES][] = [
  [/^application\/vnd\.openxmlformats-officedocument\.spreadsheetml\./i, "excel"],
  [/^application\/vnd\.openxmlformats-officedocument\.presentationml\./i, "powerpoint"],
  [/^application\/vnd\.oasis\.opendocument\./i, "opendocument"],
  [/^application\/(?:msword|vnd\.ms-excel|vnd\.ms-powerpoint)$/i, "oldOffice"],
  [/^(?:application|text)\/rtf$/i, "rtf"],
  [/^(?:text\/html|application\/xhtml\+xml|multipart\/related)$/i, "webPage"],
];
export function otherKindByName(file: { name: string; type: string }): string | null {
  const kind = BY_ENDING.find(([ending]) => ending.test(file.name.trim()))?.[1] ?? BY_TYPE.find(([type]) => type.test(file.type.trim()))?.[1];
  return kind ? OTHER_KIND_MESSAGES[kind] : null;
}
