"use client";

import { useActionState, useState } from "react";
import { recordCashMovement } from "@/app/actions/cash-register";

export function CashMovementForm({ mode, storeId, requestKey, sessionId, revision }: {
  mode: "open" | "movement" | "close"; storeId: string; requestKey: string; sessionId?: string; revision?: number;
}) {
  const [state, submit, pending] = useActionState(recordCashMovement, {});
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState("expense");
  const label = mode === "open" ? "Abrir caixa" : mode === "close" ? "Confirmar fechamento" : "Registrar movimento";
  return <form action={submit} className="store-filter-grid">
    <input type="hidden" name="store_id" value={storeId} />
    <input type="hidden" name="request_key" value={requestKey} />
    {sessionId && <input type="hidden" name="session_id" value={sessionId} />}
    {revision !== undefined && <input type="hidden" name="revision" value={revision} />}
    {mode === "movement" ? <label className="store-filter-field">Movimento<select name="kind" value={kind} onChange={event => setKind(event.target.value)}>
      <option value="expense">Saída para despesa</option><option value="withdrawal">Sangria</option><option value="supply">Suprimento</option>
    </select></label> : <input type="hidden" name="kind" value={mode} />}
    <label className="store-filter-field">{mode === "open" ? "Dinheiro inicial (R$)" : mode === "close" ? "Dinheiro contado (R$)" : "Valor (R$)"}
      <input name="amount" inputMode="decimal" placeholder="0,00" required maxLength={20} value={amount} onChange={event => setAmount(event.target.value)} />
    </label>
    {mode !== "open" && <label className="store-filter-field">{mode === "close" ? "Motivo se houver diferença" : "Motivo"}
      <input name="reason" maxLength={400} minLength={3} required={mode === "movement"} value={reason} onChange={event => setReason(event.target.value)} />
    </label>}
    <div className="inline-actions"><button className="chronicle-button" data-primary type="submit" disabled={pending}>{pending ? "Registrando…" : label}</button></div>
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
  </form>;
}
