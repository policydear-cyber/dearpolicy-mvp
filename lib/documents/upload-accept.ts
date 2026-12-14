/** The kinds of file the Documents upload accepts. The file picker's accept list and a file dragged onto the box share it. */
export const UPLOAD_ACCEPT = "application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png,image/webp,.webp,image/tiff,.tif,.tiff,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx";

/** Whether a dropped file is one the picker would have offered: by its name's ending, or by its declared type. */
export function acceptedUpload(file: { name: string; type: string }): boolean {
  const name = file.name.toLowerCase();
  return UPLOAD_ACCEPT.split(",").some((kind) => kind.startsWith(".") ? name.endsWith(kind) : file.type === kind);
}
