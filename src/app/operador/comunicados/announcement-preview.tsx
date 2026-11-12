"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { STORE_SEGMENTS } from "@/lib/store/registration";

type Draft = { title: string; body: string; audience: string; segment: string; store_id: string; visible_from: string; email: string };
const EMPTY: Draft = { title: "", body: "", audience: "all", segment: "", store_id: "", visible_from: "", email: "" };
const NAMES = Object.keys(EMPTY) as (keyof Draft)[];

/** Live preview of the announcement as the stores will see it, fed by the form with id "ann-form" (no server round trip). */
export function AnnouncementPreview({ stores }: { stores: { id: string; name: string; segment: string | null }[] }) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  useEffect(() => {
    const read = () => {
      const form = document.getElementById("ann-form") as HTMLFormElement | null;
      if (!form) return;
      const data = new FormData(form);
      setDraft(Object.fromEntries(NAMES.map((name) => [name, String(data.get(name) ?? "")])) as Draft);
    };
    const onEvent = (event: Event) => { if ((event.target as HTMLElement | null)?.closest?.("#ann-form")) read(); };
    document.addEventListener("input", onEvent);
    document.addEventListener("change", onEvent);
    read();
    return () => { document.removeEventListener("input", onEvent); document.removeEventListener("change", onEvent); };
  }, []);
  const reach = draft.audience === "all" ? stores.length : draft.audience === "segment" ? stores.filter((store) => draft.segment && store.segment === draft.segment).length : draft.store_id ? 1 : 0;
  const audience = draft.audience === "all" ? "Todas as lojas" : draft.audience === "segment" ? (draft.segment ? `Segmento ${STORE_SEGMENTS[draft.segment] ?? draft.segment}` : "Escolha o segmento") : stores.find((store) => store.id === draft.store_id)?.name ?? "Escolha a loja";
  const when = draft.visible_from ? `Agendado para ${new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(draft.visible_from))}` : "Publica na hora";
  return <div className="cm-preview" aria-live="polite">
    <div className="cm-notice">
      <span className="cm-bell" aria-hidden="true"><Bell size={15} /></span>
      <div><strong>{draft.title || "Título do comunicado"}</strong><p className={draft.body ? undefined : "is-ghost"}>{draft.body || "A mensagem aparece aqui enquanto você escreve."}</p><small>CredMaisPay · {when}</small></div>
    </div>
    <ul className="cm-meta">
      <li><b>Para</b><span>{audience}</span></li>
      <li><b>Alcance</b><span>{reach} loja(s)</span></li>
      <li><b>E-mail</b><span>{draft.email === "yes" && !draft.visible_from ? "Enviado também por e-mail" : draft.email === "yes" ? "Só vale para envio imediato" : "Só no painel"}</span></li>
    </ul>
  </div>;
}
