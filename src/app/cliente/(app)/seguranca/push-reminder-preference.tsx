"use client";

import { useActionState } from "react";
import { setPushReminderPreference } from "./actions";

const RESULTS: Record<string, string> = {
  ok: "Antecedência do lembrete salva.",
  invalid: "Escolha 1, 3 ou 7 dias antes do vencimento.",
  unavailable: "Não foi possível salvar agora. Tente novamente em instantes.",
};

export function PushReminderPreference({ daysBefore, unavailable }: { daysBefore: number | null; unavailable: string | null }) {
  const [result, formAction, pending] = useActionState(setPushReminderPreference, null);
  const disabled = Boolean(unavailable) || daysBefore === null || pending;
  return <form action={formAction} className="capp-form">
    <label htmlFor="push-days-before">Quando lembrar antes do vencimento?</label>
    <select id="push-days-before" name="days_before" defaultValue={daysBefore ?? ""} disabled={disabled} aria-describedby="push-reminder-help">
      {daysBefore === null && <option value="">Indisponível agora</option>}
      <option value="1">1 dia antes</option>
      <option value="3">3 dias antes</option>
      <option value="7">7 dias antes</option>
    </select>
    <p id="push-reminder-help" className="capp-muted">Ative os avisos neste aparelho para receber um lembrete antes e outro no dia do vencimento. Vale para as parcelas da compra, sem incluir entradas ou acordos. Esta escolha muda apenas os avisos push; WhatsApp e e-mail mantêm suas configurações.</p>
    {unavailable && <p className="capp-muted" role="status">{unavailable}</p>}
    <button type="submit" className="capp-button is-secondary" disabled={disabled}>{pending ? "Salvando…" : "Salvar antecedência"}</button>
    {result && <p className={`capp-toast ${result === "ok" ? "is-good" : "is-bad"}`} role={result === "ok" ? "status" : "alert"}>{RESULTS[result] ?? RESULTS.unavailable}</p>}
  </form>;
}
