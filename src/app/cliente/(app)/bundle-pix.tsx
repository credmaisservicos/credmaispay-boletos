"use client";

import { useState } from "react";
import { QrCode } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";
import { PixPoll } from "./pix-poll";

type Item = { number: number; label: string; detail: string };
const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

/** "Pagar vencidas juntas": the customer picks overdue installments and gets one Pix for all of them. The total,
 * with fine and interest, comes from the server (computed by the database), never added up here. */
export function BundlePix({ items, saleId, endpoint = "/api/cliente/pix-lote", poll = true }: {
  items: Item[]; saleId?: string; /** Payment link route (default: the app route). */ endpoint?: string; poll?: boolean;
}) {
  const [chosen, setChosen] = useState<number[]>(items.map((item) => item.number));
  const [state, setState] = useState<{ status: "idle" | "loading" | "error"; message?: string } | { status: "ready"; copyPaste: string; expiresAt: string; amountCents: number; count: number }>({ status: "idle" });
  const toggle = (number: number) => setChosen((current) => current.includes(number) ? current.filter((item) => item !== number) : [...current, number]);
  const generate = async () => {
    setState({ status: "loading" });
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sale_id: saleId, numbers: chosen }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { copyPaste?: string; expiresAt?: string; amountCents?: number; count?: number; error?: string } | null;
    if (response?.ok && body?.copyPaste && body.expiresAt && typeof body.amountCents === "number") {
      setState({ status: "ready", copyPaste: body.copyPaste, expiresAt: body.expiresAt, amountCents: body.amountCents, count: body.count ?? chosen.length });
    } else {
      setState({ status: "error", message: body?.error === "not_found" ? "Alguma parcela escolhida mudou (paga, em acordo ou ainda não vencida). Atualize a página." : body?.error === "session" ? "Entre com seu CPF para gerar o Pix." : "Não foi possível gerar o Pix agora. Tente de novo em instantes." });
    }
  };
  if (state.status === "ready") {
    const until = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(state.expiresAt));
    return <div className="capp-bundle">
      <p className="capp-bundle-total">{state.count} parcelas · <strong>{money(state.amountCents)}</strong> com multa e juros de hoje</p>
      <PixQr value={state.copyPaste} />
      <div className="capp-pay-actions"><CopyButton value={state.copyPaste} label="Copiar Pix copia e cola" className="capp-button" fallback remember={`${state.count} parcelas · ${money(state.amountCents)}`} /></div>
      <p className="capp-pay-hint">Um único Pix para todas as parcelas escolhidas. Vale até {until}. A baixa de cada parcela é automática.</p>
      {poll ? <PixPoll /> : <p className="capp-pay-hint">Depois de pagar, atualize esta página para ver as parcelas como pagas.</p>}
    </div>;
  }
  return <div className="capp-bundle">
    <fieldset className="capp-bundle-list">
      <legend>Escolha as parcelas vencidas</legend>
      {items.map((item) => <label key={item.number} className="capp-bundle-item">
        <input type="checkbox" checked={chosen.includes(item.number)} onChange={() => toggle(item.number)} />
        <span><strong>{item.label}</strong><small>{item.detail}</small></span>
      </label>)}
    </fieldset>
    <p className="capp-pay-hint">O total com multa e juros até hoje aparece ao gerar o Pix.</p>
    <div className="capp-pay-actions">
      <button type="button" className="capp-button" onClick={generate} disabled={state.status === "loading" || chosen.length < 2}>
        <QrCode size={16} aria-hidden /> {state.status === "loading" ? "Gerando Pix…" : `Gerar um Pix para ${chosen.length} parcelas`}
      </button>
    </div>
    {chosen.length < 2 && <p className="capp-pay-note">Escolha pelo menos 2 parcelas. Para uma só, use o Pix da própria parcela.</p>}
    {state.status === "error" && <p className="capp-pay-note" role="alert">{state.message}</p>}
  </div>;
}
