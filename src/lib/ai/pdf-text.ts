import { extractText, getDocumentProxy } from "unpdf";

export const PDF_TEXT_LIMITS = { maxPages: 40, maxChars: 120_000, minCharsPerPage: 120 } as const;

/**
 * Native text of a PDF, one string per page (page 1 first). Null when the file has no usable text layer (scanned or
 * image-only), is too large, or cannot be parsed: the caller then falls back to reading the pages as images.
 */
export async function nativePdfPages(data: Uint8Array): Promise<string[] | null> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    if (pdf.numPages < 1 || pdf.numPages > PDF_TEXT_LIMITS.maxPages) return null;
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = text.map((page) => page.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim());
    const total = pages.reduce((sum, page) => sum + page.length, 0);
    if (total > PDF_TEXT_LIMITS.maxChars || total / pages.length < PDF_TEXT_LIMITS.minCharsPerPage) return null;
    return pages;
  } catch {
    return null;
  }
}
