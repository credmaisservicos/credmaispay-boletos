"use client";

import { useActionState, useEffect, useState } from "react";
import { unstable_rethrow } from "next/navigation";
import { Bell } from "lucide-react";
import { createAnnouncement, type AnnouncementFormState } from "@/app/actions/operator-tools";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { STORE_SEGMENTS } from "@/lib/store/registration";

type Store = { id: string; name: string; segment: string | null };
type Draft = { title: string; body: string; audience: string; segment: string; store_id: string; visible_from: string; email: string };
const EMPTY: Draft = { title: "", body: "", audience: "all", segment: "", store_id: "", visible_from: "", email: "" };
const FIELDS = Object.keys(EMPTY) as (keyof Draft)[];

export function OperatorAnnouncementComposer({ segments, stores }: { segments: string[]; stores: Store[] }) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [state, action] = useActionState<AnnouncementFormState, FormData>(async (previous, data) => {
    const values = Object.fromEntries(FIELDS.map((name) => [name, String(data.get(name) ?? "")]));
    try { return await createAnnouncement(previous, data); }
    catch (error) { unstable_rethrow(error); return { values, message: "Não foi possível confirmar o envio. Os campos foram preservados; confira a lista antes de tentar novamente." }; }
  }, {});
  const stateKey = JSON.stringify(state.values ?? {});
  useEffect(() => {
    const form = document.getElementById("ann-form") as HTMLFormElement | null;
    if (!form) return;
    const read = () => { const data = new FormData(form); setDraft(Object.fromEntries(FIELDS.map((name) => [name, String(data.get(name) ?? "")])) as Draft); };
    form.addEventListener("input", read); form.addEventListener("change", read); read();
    return () => { form.removeEventListener("input", read); form.removeEventListener("change", read); };
  }, [stateKey]);
  const reach = draft.audience === "all" ? stores.length : draft.audience === "segment" ? stores.filter((store) => draft.segment && store.segment === draft.segment).length : draft.store_id ? 1 : 0;
  const audience = draft.audience === "all" ? "Todas as lojas" : draft.audience === "segment" ? (draft.segment ? `Segmento ${STORE_SEGMENTS[draft.segment] ?? draft.segment}` : "Escolha um segmento") : stores.find((store) => store.id === draft.store_id)?.name ?? "Escolha uma loja";
  const scheduled = Boolean(draft.visible_from);

  return <div className="a2-announcement-composer">
    <form action={action} id="ann-form" key={stateKey}>
      {state.message && <p className="a2-announcement-error" role="alert">{state.message}</p>}
      <label>Título<input name="title" defaultValue={state.values?.title} required minLength={3} maxLength={120} /></label>
      <label>Mensagem<textarea name="body" defaultValue={state.values?.body} rows={5} required minLength={3} maxLength={4000} /></label>
      <div className="a2-announcement-grid">
        <label>Destinatários<select name="audience" defaultValue={state.values?.audience ?? "all"}><option value="all">Todas as lojas</option><option value="segment">Por segmento</option><option value="store">Uma loja</option></select></label>
        <label>Segmento<select name="segment" defaultValue={state.values?.segment ?? ""}><option value="">Escolha</option>{segments.map((key) => <option key={key} value={key}>{STORE_SEGMENTS[key] ?? key}</option>)}</select></label>
        <label>Loja<select name="store_id" defaultValue={state.values?.store_id ?? ""}><option value="">Escolha</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      </div>
      <label>Publicar em<input name="visible_from" type="datetime-local" defaultValue={state.values?.visible_from} /><small>Deixe em branco para publicar imediatamente.</small></label>
      <label className="a2-announcement-check"><input type="checkbox" name="email" value="yes" defaultChecked={state.values?.email === "yes"} />Enviar também por e-mail no envio imediato</label>
      <AdminSubmit pendingLabel="Publicando…">Publicar comunicado</AdminSubmit>
    </form>
    <aside aria-label="Prévia para as lojas"><header><span><Bell size={16} aria-hidden="true" /></span><div><strong>Prévia na loja</strong><small>{scheduled ? "Agendado" : "Publicação imediata"}</small></div></header>
      <article><strong>{draft.title || "Título do comunicado"}</strong><p>{draft.body || "A mensagem aparecerá aqui enquanto você escreve."}</p><small>CredMaisPay · {scheduled ? "Data e hora programadas" : "Disponível após a publicação"}</small></article>
      <dl><div><dt>Destinatários</dt><dd>{audience}</dd></div><div><dt>Alcance estimado</dt><dd>{reach} loja(s)</dd></div><div><dt>Canal adicional</dt><dd>{draft.email === "yes" && !scheduled ? "E-mail" : "Somente painel"}</dd></div></dl>
    </aside>
  </div>;
}
