"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { discardApplicationDrafts } from "@/app/actions/application-management";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";

const FORM = "lv-bulk";
const boxes = () => Array.from(document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form=${FORM}][name=ids]`));

/** Row checkbox of the bulk selection (native checkbox: Tab and Space work). `draft` marks rows that can be discarded. */
export function BulkCheck({ id, draft, label }: { id: string; draft: boolean; label: string }) {
  return <label className="lv-check-target">
    <input className="lv-check" type="checkbox" form={FORM} name="ids" value={id} data-draft={draft ? "1" : undefined} aria-label={label} />
  </label>;
}

/** Selects or clears every row of the page. */
export function BulkSelectAll() {
  const [state, setState] = useState({ all: false, some: false });
  useEffect(() => {
    const sync = () => { const list = boxes(), on = list.filter((box) => box.checked).length; setState({ all: list.length > 0 && on === list.length, some: on > 0 && on < list.length }); };
    sync();
    document.addEventListener("change", sync);
    return () => document.removeEventListener("change", sync);
  }, []);
  return <label className="lv-check-target lv-check-all">
    <input className="lv-check" type="checkbox" checked={state.all} ref={(input) => { if (input) input.indeterminate = state.some; }} aria-label="Selecionar todas as solicitações desta página"
      onChange={(event) => { for (const box of boxes()) box.checked = event.target.checked; document.dispatchEvent(new Event("change")); }} />
    <span>Selecionar todas</span>
  </label>;
}

/**
 * Bulk bar of the store list: export the selected rows (same CSV route, filtered by `ids`) and discard the selected
 * drafts (same RPC as the single discard, behind a confirmation). Only rendered for profiles that sell.
 */
export function BulkActions({ query }: { query: string }) {
  const [count, setCount] = useState({ rows: 0, drafts: 0 });
  useEffect(() => {
    const sync = () => { const on = boxes().filter((box) => box.checked); setCount({ rows: on.length, drafts: on.filter((box) => box.dataset.draft === "1").length }); };
    sync();
    document.addEventListener("change", sync);
    return () => document.removeEventListener("change", sync);
  }, []);
  const hidden = [...new URLSearchParams(query)].filter(([key]) => key !== "pagina" && key !== "ver");
  const drafts = () => boxes().filter((box) => box.checked && box.dataset.draft === "1").map((box) => box.value);
  const selectionLabel = count.rows ? `${count.rows} ${count.rows === 1 ? "selecionada" : "selecionadas"}` : "";
  return <>
    <form id={FORM} method="get" action="/loja/solicitacoes/exportar" hidden>
      {hidden.map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
    </form>
    <span className="screen-reader-only" role="status">{selectionLabel || "Nenhuma solicitação selecionada"}</span>
    {count.rows > 0 && <div className="request-selection" role="group" aria-label="Ações com as selecionadas">
      <strong aria-hidden="true">{selectionLabel}</strong>
      <button className="chronicle-button" type="submit" form={FORM}><Download size={16} aria-hidden /> Exportar selecionadas</button>
      {count.drafts > 0 && <ModalAction label={`Descartar rascunhos (${count.drafts})`} tone="danger" triggerClassName="chronicle-button">
        <form action={(data) => { for (const id of drafts()) data.append("ids", id); return discardApplicationDrafts(data); }} className="boleto-form">
          <p className="form-microcopy !m-0">Descarta {count.drafts} rascunho(s). Somente rascunhos sem envio, análise, venda ou documentos registrados são descartados; os outros ficam como estão. Os descartados podem ser restaurados no filtro Rascunhos descartados.</p>
          <label className="cancel-confirm"><input type="checkbox" required /> Confirmo o descarte dos rascunhos selecionados</label>
          <PendingSubmit className="button-secondary button-danger !min-h-9" pendingLabel="Descartando…">Descartar rascunhos</PendingSubmit>
        </form>
      </ModalAction>}
    </div>}
  </>;
}
