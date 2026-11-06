"use client";

import { useEffect, useState } from "react";

/** QR code of a Pix copy-and-paste code, so the customer pays at the counter with the phone. */
export function PixQr({ value, label = "QR code do Pix" }: { value: string; label?: string }) {
  const [result, setResult] = useState<{ value: string; svg: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void import("qrcode").then(({ default: QRCode }) => QRCode.toString(value, { type: "svg", margin: 1, errorCorrectionLevel: "M" }))
      .then((svg) => { if (alive) setResult({ value, svg }); })
      .catch(() => { if (alive) setResult({ value, svg: "" }); });
    return () => { alive = false; };
  }, [value]);
  if (result?.value !== value) return null;
  if (!result.svg) return <p className="form-microcopy" role="status">Não foi possível mostrar o QR code. Use o código Pix copia e cola.</p>;
  return <div className="pix-qr" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: result.svg }} />;
}
