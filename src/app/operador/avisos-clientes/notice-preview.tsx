"use client";

import { useEffect, useState } from "react";

type Notice = { title: string; body: string; tone: string };
const TONES: Record<string, string> = { info: "is-info", aviso: "is-aviso", promo: "is-promo" };

/** Live preview of the customer app home: shows what is being typed in the form with id "cust-ann-form", or the notice that is on air now. */
export function CustomerNoticePreview({ live }: { live: Notice | null }) {
  const [draft, setDraft] = useState<Notice | null>(null);
  useEffect(() => {
    const read = () => {
      const form = document.getElementById("cust-ann-form") as HTMLFormElement | null;
      if (!form) return;
      const data = new FormData(form);
      const next = { title: String(data.get("title") ?? "").trim(), body: String(data.get("body") ?? "").trim(), tone: String(data.get("tone") ?? "info") };
      setDraft(next.title || next.body ? next : null);
    };
    const onEvent = (event: Event) => { if ((event.target as HTMLElement | null)?.closest?.("#cust-ann-form")) read(); };
    document.addEventListener("input", onEvent);
    document.addEventListener("change", onEvent);
    return () => { document.removeEventListener("input", onEvent); document.removeEventListener("change", onEvent); };
  }, []);
  const shown = draft ?? live;
  return <figure className="phone-preview" aria-label="Como o cliente vê no app">
    <div className="phone-screen"><span className="phone-notch" aria-hidden="true" /><small className="phone-app">CredMaisPay</small><p className="phone-hello">Olá, Maria</p>
      {shown ? <div className={`phone-notice ${TONES[shown.tone] ?? "is-info"}`} aria-live="polite"><strong>{shown.title || "Título do aviso"}</strong><span>{shown.body || "O texto aparece aqui enquanto você escreve."}</span></div> : <div className="phone-notice is-empty"><strong>Nenhum aviso no ar</strong><span>O próximo aviso publicado aparece aqui, no início do app.</span></div>}
      <div className="phone-card" aria-hidden="true"><b>Próxima parcela</b><i /><i /></div><div className="phone-card" aria-hidden="true"><b>Minhas compras</b><i /></div></div>
    <figcaption>{draft ? "Prévia do que você está escrevendo" : live ? "Aviso que está no ar agora" : "Prévia do início do app"}</figcaption></figure>;
}
