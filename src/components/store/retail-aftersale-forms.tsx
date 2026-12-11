"use client";

import { useActionState, useState } from "react";
import { ModalAction } from "@/components/modal-action";
import { createRetailAftersaleCase, updateRetailAftersaleCase, type RetailActionState } from "@/app/actions/retail-sales";

const kinds = { warranty: "Garantia", exchange: "Troca", return: "Devolução", repair: "Assistência técnica" } as const;
const statuses = { open: "Aberto", reviewing: "Em análise", awaiting_customer: "Aguardando cliente", in_progress: "Em andamento", resolved: "Resolvido", rejected: "Não atendido", cancelled: "Cancelado" } as const;
const next: Record<string, string[]> = {
  open: ["reviewing", "in_progress", "cancelled"],
  reviewing: ["awaiting_customer", "in_progress", "resolved", "rejected", "cancelled"],
  awaiting_customer: ["reviewing", "in_progress", "cancelled"],
  in_progress: ["awaiting_customer", "resolved", "rejected"],
};

export function RetailAftersaleOpenForm({ saleId, itemId, requestKey }: { saleId: string; itemId: string; requestKey: string }) {
  const [state, action, pending] = useActionState(createRetailAftersaleCase, {} as RetailActionState);
  const [stableRequestKey] = useState(requestKey);
  const [kind, setKind] = useState("warranty");
  const [summary, setSummary] = useState("");
  return <form action={action} className="retail-case-form">
    <input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="sale_item_id" value={itemId} /><input type="hidden" name="request_key" value={stableRequestKey} />
    <label><span>Tipo de atendimento</span><select name="kind" required value={kind} onChange={event => setKind(event.target.value)}>{Object.entries(kinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label><span>Relato do cliente</span><textarea name="summary" required minLength={3} maxLength={1000} rows={3} placeholder="Descreva o problema ou pedido." value={summary} onChange={event => setSummary(event.target.value)} /></label>
    <button className="chronicle-button" data-primary type="submit" disabled={pending}>{pending ? "Abrindo…" : "Abrir atendimento"}</button>
    {state.error && <p className="retail-form-error" role="alert">{state.error}</p>}
  </form>;
}

export function RetailAftersaleUpdateForm({ saleId, caseId, status, requestKey }: { saleId: string; caseId: string; status: string; requestKey: string }) {
  const [state, action, pending] = useActionState(updateRetailAftersaleCase, {} as RetailActionState);
  const [stableRequestKey] = useState(requestKey);
  const [nextStatus, setNextStatus] = useState("");
  const [notes, setNotes] = useState("");
  const allowed = next[status] ?? [];
  if (!allowed.length) return <p className="form-microcopy">Atendimento encerrado em {statuses[status as keyof typeof statuses] ?? status}.</p>;
  return <ModalAction label="Atualizar etapa" triggerClassName="chronicle-button">
    <form action={action} className="retail-case-update">
      <input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="case_id" value={caseId} /><input type="hidden" name="request_key" value={stableRequestKey} />
      <label><span>Próxima etapa</span><select name="status" required value={nextStatus} onChange={event => setNextStatus(event.target.value)}><option value="" disabled>Selecione a etapa</option>{allowed.map(value => <option key={value} value={value}>{statuses[value as keyof typeof statuses]}</option>)}</select></label>
      <label><span>Atualização do atendimento</span><textarea name="notes" required minLength={3} maxLength={1000} rows={2} placeholder="O que foi feito ou combinado?" value={notes} onChange={event => setNotes(event.target.value)} /></label>
      <button className="chronicle-button" data-primary type="submit" disabled={pending}>{pending ? "Salvando…" : "Salvar atualização"}</button>
      {state.error && <p className="retail-form-error" role="alert">{state.error}</p>}
    </form>
  </ModalAction>;
}
