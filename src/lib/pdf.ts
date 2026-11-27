import "server-only";

/**
 * Minimal text PDF (A4, Helvetica, WinAnsi) for contracts: title, wrapped paragraphs, footer with
 * page numbers. Enough for a signed-text record; no external dependency.
 */
const WIN_ANSI: Record<string, number> = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99 };

function encode(text: string) {
  const bytes: number[] = [];
  for (const char of text.normalize("NFC")) {
    const code = char.codePointAt(0)!;
    const mapped = WIN_ANSI[char] ?? (code < 256 ? code : 0x3f);
    if (mapped === 0x28 || mapped === 0x29 || mapped === 0x5c) bytes.push(0x5c);
    bytes.push(mapped);
  }
  return bytes;
}

// Approximate Helvetica widths (per 1000 em) good enough for line wrapping.
const width = (text: string, size: number) => [...text].reduce((sum, char) => sum + (/[il.,:;'!|]/.test(char) ? 260 : /[mwMW]/.test(char) ? 820 : /[A-Z]/.test(char) ? 640 : /\s/.test(char) ? 278 : 540), 0) * size / 1000;

function wrap(text: string, size: number, max: number) {
  const lines: string[] = [];
  for (const paragraph of text.replace(/\r\n/g, "\n").split("\n")) {
    if (!paragraph.trim()) { lines.push(""); continue; }
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (width(next, size) > max && line) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

export function textPdf({ title, body, footer, layout, sections = [] }: { title: string; body: string; footer: string; layout?: "contract"; sections?: string[] }) {
  const pageWidth = 595, pageHeight = 842, margin = 56, size = 10, leading = 14;
  const styled = layout === "contract";
  const perPage = Math.floor((pageHeight - margin * 2 - (styled ? 88 : 40)) / (styled ? 16 : leading));
  const pages: string[][] = [];
  for (const section of [body, ...sections]) {
    const lines = wrap(section, size, pageWidth - margin * 2);
    for (let index = 0; index < lines.length;) {
      let end = Math.min(index + perPage, lines.length);
      // A clause heading belongs with its first line, not alone at the foot of a page.
      if (styled && end < lines.length && /^\d+\.\s+[^a-z]+$/.test(lines[end - 1])) end--;
      pages.push(lines.slice(index, end));
      index = end;
    }
  }
  if (!pages.length) pages.push([]);

  const objects: number[][] = [];
  const add = (content: number[]) => { objects.push(content); return objects.length; };
  const ascii = (text: string) => [...Buffer.from(text, "latin1")];
  const catalog = add([]); const pagesRef = add([]);
  const font = add(ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"));
  const bold = add(ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"));
  const pageRefs: number[] = [];
  pages.forEach((pageLines, pageIndex) => {
    const parts: number[] = [];
    const text = (x: number, y: number, fontRef: string, fontSize: number, value: string) => parts.push(...ascii(`BT /${fontRef} ${fontSize} Tf ${x} ${y} Td (`), ...encode(value), ...ascii(") Tj ET\n"));
    let y = pageHeight - margin;
    if (styled) {
      parts.push(...ascii("0.03 0.4 0.95 rg\n"));
      text(margin, y, "F2", 16, "CredMaisPay");
      parts.push(...ascii(`0.03 0.4 0.95 RG 1 w ${margin} ${y - 14} m ${pageWidth - margin} ${y - 14} l S\n0.08 0.1 0.14 rg\n`));
      y -= 46;
      text(margin, y, "F2", pageIndex === 0 ? 20 : 12, pageIndex === 0 ? title : `${title} - continuação`);
      y -= 30;
    } else if (pageIndex === 0) { text(margin, y, "F2", 14, title); y -= 28; }
    for (const line of pageLines) {
      const heading = styled && /^(?:\d+\.\s+[^a-z]+|ACEITE ELETRÔNICO|SITUAÇÃO:.*)$/.test(line);
      text(margin, y, heading ? "F2" : "F1", heading ? 11 : size, line);
      y -= styled ? 16 : leading;
    }
    if (styled) parts.push(...ascii(`0.85 0.87 0.9 RG 0.5 w ${margin} ${margin - 4} m ${pageWidth - margin} ${margin - 4} l S\n0.35 0.39 0.45 rg\n`));
    text(margin, margin - 20, "F1", 8, `${footer} · página ${pageIndex + 1} de ${pages.length}`);
    const stream = add([...ascii(`<< /Length ${parts.length} >>\nstream\n`), ...parts, ...ascii("\nendstream")]);
    pageRefs.push(add(ascii(`<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${font} 0 R /F2 ${bold} 0 R >> >> /Contents ${stream} 0 R >>`)));
  });
  objects[catalog - 1] = ascii(`<< /Type /Catalog /Pages ${pagesRef} 0 R >>`);
  objects[pagesRef - 1] = ascii(`<< /Type /Pages /Kids [${pageRefs.map((ref) => `${ref} 0 R`).join(" ")}] /Count ${pageRefs.length} >>`);

  const out: number[] = ascii("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const offsets: number[] = [];
  objects.forEach((content, index) => { offsets.push(out.length); out.push(...ascii(`${index + 1} 0 obj\n`), ...content, ...ascii("\nendobj\n")); });
  const xref = out.length;
  out.push(...ascii(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`));
  return new Uint8Array(out);
}
