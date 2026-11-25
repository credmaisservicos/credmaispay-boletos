export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_UPLOAD_REQUEST_BYTES = MAX_ATTACHMENT_BYTES + 64 * 1024;

/** Type by magic bytes (PNG, JPEG, PDF); the browser-declared type is never trusted. */
export function sniffAttachment(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return { mime: "application/pdf", ext: "pdf" };
  return null;
}

/**
 * Checks a stored object against its row before it goes to OCR or AI: the declared size and type are only what the
 * uploader claimed. Returns null when the real bytes match, "tamanho" when over the budget, "tipo" when they differ.
 */
export function storedBytesProblem(bytes, declaredMime, maxBytes) {
  if (!bytes?.length || bytes.length > maxBytes) return "tamanho";
  return sniffAttachment(bytes)?.mime === declaredMime ? null : "tipo";
}

/** Checks an uploaded file (1 byte to 10 MB, real type). Returns the bytes and type, or an error flag. */
export async function inspectUpload(file) {
  if (!(file instanceof File) || file.size < 1) return { error: "erro" };
  if (file.size > MAX_ATTACHMENT_BYTES) return { error: "tamanho" };
  let bytes;
  try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { return { error: "erro" }; }
  const kind = sniffAttachment(bytes);
  return kind ? { bytes, ...kind } : { error: "tipo" };
}
