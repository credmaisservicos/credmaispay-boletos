"use client";

import { useState, type FormEvent } from "react";
import { revokePreapprovals } from "@/app/actions/credit-lists";

export function PreapprovalBatchRevoke({ returnTo }: { returnTo: string }) {
  const [selection, setSelection] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const collect = () => Array.from(document.querySelectorAll<HTMLInputElement>('#pa-bulk input[name="selection"]:checked')).map((input) => input.value);
  const prepare = () => {
    const next = collect();
    setSelection(next);
    setMessage(next.length ? "" : "Selecione ao menos uma oferta.");
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    if (!selection.length) { event.preventDefault(); setMessage("Selecione ao menos uma oferta."); }
  };
  return <details className="opa-batch-revoke">
    <summary className="btn btn-sm btn-red" onClick={() => { if (!selection.length) prepare(); }}>Revogar selecionados</summary>
    <form action={revokePreapprovals} onSubmit={submit}>
      <input type="hidden" name="return_to" value={returnTo} />
      {selection.map((value) => <input key={value} type="hidden" name="selection" value={value} />)}
      <p>As ofertas selecionadas deixarão de aparecer para a loja e para o cliente.</p>
      <button className="btn btn-sm" type="button" onClick={prepare}>Atualizar seleção</button>
      <label><input type="checkbox" name="confirmed" value="on" required /> Confirmo a revogação das {selection.length} ofertas selecionadas.</label>
      <button className="btn btn-sm btn-red" type="submit">Confirmar revogação</button>
      {message && <span role="alert">{message}</span>}
    </form>
  </details>;
}
