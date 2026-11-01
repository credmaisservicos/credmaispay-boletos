"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** QR code of a Pix copy-and-paste code, so the customer pays at the counter with the phone. */
export function PixQr({ value }: { value: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => { let alive = true; void QRCode.toString(value, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).then((result) => { if (alive) setSvg(result); }); return () => { alive = false; }; }, [value]);
  if (!svg) return null;
  return <div className="pix-qr" aria-label="QR code do Pix" dangerouslySetInnerHTML={{ __html: svg }} />;
}
