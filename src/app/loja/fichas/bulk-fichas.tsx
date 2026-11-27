"use client";

import { useState } from "react";
import { bulkStorePreApplications } from "@/app/actions/store-tools";
import { PendingSubmit } from "@/components/pending-submit";

export function BulkFichas({ back, canDiscard, assignees }: { back: string; canDiscard: boolean; assignees: { user_id: string; display_name: string }[] }) {
  const [operation, setOperation] = useState("");
  return <form id="fichas-bulk" action={bulkStorePreApplications} className="ob-card inline-actions">
    <input type="hidden" name="voltarFichas" value={back} />
    <label className="store-filter-field">Ação para as fichas marcadas<select name="operation" value={operation} onChange={(event) => setOperation(event.target.value)} required>
      <option value="" disabled>Escolha a ação</option>
      {assignees.length > 0 && <option value="assign">Atribuir responsável</option>}
      {canDiscard && <option value="discard">Descartar da fila</option>}
    </select></label>
    {operation === "assign" && <label className="store-filter-field">Responsável<select name="user_id" required defaultValue="">
      <option value="" disabled>Escolher pessoa</option>
      {assignees.map((person) => <option key={person.user_id} value={person.user_id}>{person.display_name}</option>)}
    </select></label>}
    {operation === "discard" && <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required /> Confirmo o descarte das fichas marcadas</label>}
    <PendingSubmit className="button-secondary" pendingLabel="Aplicando…">Aplicar às fichas marcadas</PendingSubmit>
  </form>;
}
