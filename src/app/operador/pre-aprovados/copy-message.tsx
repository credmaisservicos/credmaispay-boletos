"use client";

import { useState } from "react";

/** A ready WhatsApp text the analyst copies and adapts; nothing is sent from here. */
export function CopyMessage({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setState("done"); } catch { setState("failed"); }
  };
  return <div className="opa-copy">
    <label htmlFor="pa-whatsapp">Mensagem de WhatsApp</label>
    <textarea id="pa-whatsapp" readOnly rows={5} value={text} />
    <button type="button" className="a2-button" onClick={copy}>Copiar mensagem</button>
    <span role="status" className="opa-muted">{state === "done" ? "Copiada." : state === "failed" ? "Não foi possível copiar. Selecione o texto e copie." : "Troque {nome}, {valor}, {validade} e {loja} antes de enviar."}</span>
  </div>;
}
