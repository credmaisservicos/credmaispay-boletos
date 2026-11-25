// Panel preview only: documents open a fictitious static file, never the private document route (blocked there).
export const PREVIEW_DOCUMENT_PDF = "/previa/documentos/ficticio.pdf";
export const PREVIEW_DOCUMENT_IMAGE = "/previa/documentos/ficticio.svg";

/** @param {string} id @param {string} mime @param {boolean} [preview] */
export function documentSrc(id, mime, preview = false) {
  if (!preview) return `/api/documentos/${encodeURIComponent(id)}`;
  return mime.startsWith("image/") ? PREVIEW_DOCUMENT_IMAGE : PREVIEW_DOCUMENT_PDF;
}
