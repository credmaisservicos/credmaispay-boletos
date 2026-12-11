"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { bulkStorePreApplications } from "@/app/actions/store-tools";
import { PendingSubmit } from "@/components/pending-submit";

const checkedFichas = () => document.querySelectorAll<HTMLInputElement>('input[form="fichas-bulk"][name="ids"]:checked');

export function BulkFichas({ back, canDiscard, assignees }: { back: string; canDiscard: boolean; assignees: { user_id: string; display_name: string }[] }) {
  const [operation, setOperation] = useState("");
  const [selected, setSelected] = useState(0);
  useEffect(() => {
    const sync = () => {
      const count = checkedFichas().length;
      setSelected(count);
      if (!count) setOperation("");
    };
    sync();
    document.addEventListener("change", sync);
    return () => document.removeEventListener("change", sync);
  }, []);

  const selectionLabel = `${selected} ${selected === 1 ? "ficha selecionada" : "fichas selecionadas"}`;
  const clear = () => {
    for (const checkbox of checkedFichas()) checkbox.checked = false;
    setSelected(0);
    setOperation("");
  };
  return <>
    <span className="screen-reader-only" role="status">{selected ? selectionLabel : "Nenhuma ficha selecionada"}</span>
    <form id="fichas-bulk" action={bulkStorePreApplications} className="fichas-bulk" hidden={!selected} aria-label="Ações para as fichas selecionadas">
      <input type="hidden" name="voltarFichas" value={back} />
      <div className="fichas-bulk-heading">
        <strong aria-hidden="true">{selectionLabel}</strong>
        <button className="chronicle-button" type="button" onClick={clear} aria-label="Limpar seleção"><X size={16} aria-hidden /></button>
      </div>
      <label className="store-filter-field">Ação em lote<select name="operation" value={operation} onChange={(event) => setOperation(event.target.value)} required>
        <option value="" disabled>Escolha a ação</option>
        {assignees.length > 0 && <option value="assign">Atribuir responsável</option>}
        {canDiscard && <option value="discard">Descartar da fila</option>}
      </select></label>
      {operation === "assign" && <label className="store-filter-field">Responsável<select name="user_id" required defaultValue="">
        <option value="" disabled>Escolher pessoa</option>
        {assignees.map((person) => <option key={person.user_id} value={person.user_id}>{person.display_name}</option>)}
      </select></label>}
      {operation === "discard" && <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required /> Confirmo o descarte das fichas marcadas</label>}
      <PendingSubmit className="chronicle-button" pendingLabel="Aplicando…">Aplicar às fichas marcadas</PendingSubmit>
    </form>
  </>;
}
