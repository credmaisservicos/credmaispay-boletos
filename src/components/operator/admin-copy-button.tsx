"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export function AdminCopyButton({ value, label = "Copiar link" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return <>
    <button type="button" className="a2-button" onClick={async () => {
      try {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      } catch { setFailed(true); }
    }}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? "Copiado" : label}</button>
    {failed && <label className="a2-copy-fallback" role="alert">Cópia automática indisponível. Selecione o conteudo e copie.<input readOnly value={value} onFocus={(event) => event.currentTarget.select()} /></label>}
  </>;
}
