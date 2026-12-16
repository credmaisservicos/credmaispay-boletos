"use client";

import { useEffect, useState } from "react";

export function AdminPlatformNoticePreview({ initialText, initialUntil }: { initialText: string; initialUntil: string }) {
  const [draft, setDraft] = useState({ text: initialText, until: initialUntil });
  useEffect(() => {
    const update = (event: Event) => {
      if (!(event.target as HTMLElement | null)?.closest?.("#platform-notice-form")) return;
      const form = document.getElementById("platform-notice-form") as HTMLFormElement | null;
      if (!form) return;
      const data = new FormData(form);
      setDraft({ text: String(data.get("notice_text") ?? ""), until: String(data.get("notice_until") ?? "") });
    };
    document.addEventListener("input", update);
    document.addEventListener("change", update);
    return () => { document.removeEventListener("input", update); document.removeEventListener("change", update); };
  }, []);

  return <section className="a2-platform-notice-preview" aria-live="polite" aria-label="Prévia do aviso">
    <header><strong>Painel CredMais</strong><span>Prévia</span></header>
    {draft.text.trim() ? <article><strong>Aviso</strong><p>{draft.text}</p>{draft.until && <small>Mostrar até {draft.until}</small>}</article> : <div className="a2-platform-notice-empty">Sem aviso visível</div>}
  </section>;
}
