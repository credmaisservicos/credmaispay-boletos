/** Interleaved 2 of 5 patterns (n = narrow, w = wide) used by Brazilian boleto barcodes. */
const ITF: Record<string, string> = { "0": "nnwwn", "1": "wnnnw", "2": "nwnnw", "3": "wwnnn", "4": "nnwnw", "5": "wnwnn", "6": "nwwnn", "7": "nnnww", "8": "wnnwn", "9": "nwnwn" };

/** Converts the 47-digit digitable line into the 44-digit barcode number (bank boletos). */
export function barcodeFromLine(line: string) {
  const digits = line.replace(/\D/g, "");
  if (digits.length !== 47) return null;
  return digits.slice(0, 4) + digits[32] + digits.slice(33, 47) + digits.slice(4, 9) + digits.slice(10, 20) + digits.slice(21, 31);
}

/** Boleto barcode as SVG, to be scanned at the lottery shop or the bank app. */
export function BoletoBarcode({ line }: { line: string }) {
  const code = barcodeFromLine(line);
  if (!code) return null;
  const narrow = 1, wide = 3;
  const bars: { x: number; w: number }[] = [];
  let x = 10;
  const push = (pattern: string, isBar: (index: number) => boolean) => { [...pattern].forEach((width, index) => { const w = width === "w" ? wide : narrow; if (isBar(index)) bars.push({ x, w }); x += w; }); };
  push("nnnn", (index) => index % 2 === 0);
  for (let index = 0; index < code.length; index += 2) {
    const a = ITF[code[index]], b = ITF[code[index + 1]];
    const mixed = [...a].flatMap((value, position) => [value, b[position]]).join("");
    push(mixed, (position) => position % 2 === 0);
  }
  push("wnn", (index) => index % 2 === 0);
  const width = x + 10;
  return <svg className="capp-barcode" viewBox={`0 0 ${width} 60`} preserveAspectRatio="none" role="img" aria-label="Código de barras do boleto">
    <rect width={width} height="60" fill="#fff" />
    {bars.map((bar, index) => <rect key={index} x={bar.x} y="4" width={bar.w} height="52" fill="#000" />)}
  </svg>;
}
