"use client";

import { useState } from "react";
import { QrCode } from "lucide-react";
import { PixCode } from "./pix-code";
import { SensitiveText } from "./sensitive-text";
import { money } from "./format";

type Item = { number: number; label: string; detail: string };
const errors: Record<string, string> = {
  not_found: "Alguma parcela escolhida mudou ou ainda está vinculada a outra cobrança. Atualize a página.",
  session: "Entre com seu CPF para gerar o Pix.",
  boleto_replacement_failed: "O Pix não foi gerado porque não foi possível confirmar o cancelamento dos boletos. Atualize a página antes de pagar.",
};

/** "Pagar vencidas juntas": the customer picks overdue installments and gets one Pix for all of them. The total,
 * with fine and interest, comes from the server (computed by the database), never added up here. */
type Props = {
  items: Item[]; saleId?: string; /** Payment link route (default: the app route). */ endpoint?: string; poll?: boolean;
};

export function BundlePix(props: Props) {
  return <BundleCharge key={`${props.endpoint ?? "app"}:${props.saleId ?? ""}`} {...props} />;
}

function BundleCharge({ items, saleId, endpoint = "/api/cliente/pix-lote", poll = true }: Props) {
  const [chosen, setChosen] = useState<number[]>(items.map((item) => item.number));
  const [state, setState] = useState<{ status: "idle" | "loading" | "error"; message?: string } | { status: "ready"; copyPaste: string; expiresAt: string; amountCents: number; count: number; numbers: number[] }>({ status: "idle" });
  const toggle = (number: number) => setChosen((current) => current.includes(number) ? current.filter((item) => item !== number) : [...current, number]);
  const generate = async () => {
    setState({ status: "loading" });
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sale_id: saleId, numbers: chosen }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { copyPaste?: string; expiresAt?: string; amountCents?: number; count?: number; numbers?: number[]; error?: string } | null;
    if (response?.ok && body?.copyPaste && body.expiresAt && Date.parse(body.expiresAt) > Date.now() && typeof body.amountCents === "number") {
      setState({ status: "ready", copyPaste: body.copyPaste, expiresAt: body.expiresAt, amountCents: body.amountCents, count: body.count ?? chosen.length, numbers: body.numbers ?? chosen });
    } else {
      setState({ status: "error", message: errors[body?.error ?? ""] ?? "Não foi possível gerar o Pix agora. Tente de novo em instantes." });
    }
  };
  if (state.status === "ready") {
    return <div className="capp-bundle">
      <p className="capp-bundle-total">{state.count} parcelas · <strong className="sensitive-value">{money(state.amountCents)}</strong> com multa e juros de hoje</p>
      <ul className="capp-bullets" aria-label="Parcelas incluídas neste Pix">
        {state.numbers.map((number) => <li key={number}>{items.find((item) => item.number === number)?.label ?? `Parcela ${number}`}</li>)}
      </ul>
      <PixCode key={state.copyPaste} copyPaste={state.copyPaste} expiresAt={state.expiresAt} item={`${state.count} parcelas · ${money(state.amountCents)}`} poll={poll} regenerate={generate} />
    </div>;
  }
  return <div className="capp-bundle">
    <fieldset className="capp-bundle-list" disabled={state.status === "loading"}>
      <legend>Escolha as parcelas vencidas</legend>
      {items.map((item) => <label key={item.number} className="capp-bundle-item">
        <input type="checkbox" checked={chosen.includes(item.number)} onChange={() => toggle(item.number)} />
        <span><strong>{item.label}</strong><small><SensitiveText>{item.detail}</SensitiveText></small></span>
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
