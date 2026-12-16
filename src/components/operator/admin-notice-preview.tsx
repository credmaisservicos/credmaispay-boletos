"use client";

import { useEffect, useState } from "react";

type Notice = { title: string; body: string; tone: string };
const TONES: Record<string, string> = { info: "is-info", aviso: "is-warning", promo: "is-success" };

export function AdminNoticePreview({ live }: { live: Notice | null }) {
  const [draft, setDraft] = useState<Notice | null>(null);
  useEffect(() => {
    const readDraft = () => {
      const form = document.getElementById("customer-notice-form") as HTMLFormElement | null;
      if (!form) return;
      const data = new FormData(form);
      const next = { title: String(data.get("title") ?? "").trim(), body: String(data.get("body") ?? "").trim(), tone: String(data.get("tone") ?? "info") };
      setDraft(next.title || next.body ? next : null);
    };
    const onChange = (event: Event) => { if ((event.target as HTMLElement | null)?.closest?.("#customer-notice-form")) readDraft(); };
    document.addEventListener("input", onChange);
    document.addEventListener("change", onChange);
    return () => { document.removeEventListener("input", onChange); document.removeEventListener("change", onChange); };
  }, []);
  const visible = draft ?? live;

  return <section className="a2-notice-preview" aria-label="Prévia do app do cliente">
    <p>Prévia no app do cliente</p><div className="a2-notice-device"><header><strong>CredCompras</strong><span>Olá, Maria</span></header>
      {visible ? <article className={TONES[visible.tone] ?? TONES.info}><strong>{visible.title || "Título do aviso"}</strong><p>{visible.body || "O texto do aviso aparece aqui."}</p></article> : <article><strong>Nenhum aviso no ar</strong><p>O próximo aviso publicado aparecerá aqui.</p></article>}
      <div><strong>Próxima parcela</strong><span>Minhas compras</span></div>
    </div><small>{draft ? "Prévia do rascunho" : live ? "Aviso publicado agora" : "Prévia da tela inicial"}</small>
  </section>;
}
