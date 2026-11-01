"use client";

import { useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";

/** Compares a pasted boleto code with the customer's own boletos (digits only, done on the device). */
export function BoletoCheck({ known }: { known: { line: string; label: string; status: string }[] }) {
  const [value, setValue] = useState("");
  const digits = value.replace(/\D/g, "");
  const match = digits.length >= 40 ? known.find((item) => item.line.replace(/\D/g, "") === digits) : undefined;
  return <div className="capp-form">
    <label htmlFor="boleto-code">Código do boleto</label>
    <input id="boleto-code" inputMode="numeric" value={value} onChange={(event) => setValue(event.target.value)} placeholder="Cole a linha digitável" />
    {digits.length >= 40 && (match
      ? <p className="capp-toast is-good" role="status"><CheckCircle2 size={14} className="inline" /> É seu: {match.label}{match.status === "paid" ? " (já paga)" : ""}.</p>
      : <p className="capp-toast is-bad" role="alert"><XCircle size={14} className="inline" /> Este código não é de nenhuma parcela sua. Não pague e avise a CredMaisPay.</p>)}
  </div>;
}
