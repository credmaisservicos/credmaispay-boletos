"use client";

import { useState } from "react";
import { QrCode } from "lucide-react";
import { CopyButton } from "@/components/copy-button";

const ERRORS: Record<string, string> = {
  session: "Entre com seu CPF para gerar o Pix.",
  has_boleto: "Esta parcela já tem boleto. Use o código do boleto abaixo.",
  not_found: "Esta parcela não pode ser paga por Pix agora.",
};

/** "Pagar com Pix" for one installment, or for the early payoff of the purchase when no number is given:
 * asks the server for the charge and shows the copy-and-paste code. */
export function InstallmentPix({ saleId, number, primary, label = "Pagar com Pix" }: { saleId: string; number?: number; primary: boolean; label?: string }) {
  const [state, setState] = useState<{ status: "idle" | "loading" | "error"; message?: string } | { status: "ready"; copyPaste: string; expiresAt: string }>({ status: "idle" });
  const generate = async () => {
    setState({ status: "loading" });
    const response = await fetch(number ? "/api/cliente/pix" : "/api/cliente/quitacao", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sale_id: saleId, number }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { copyPaste?: string; expiresAt?: string; error?: string } | null;
    if (response?.ok && body?.copyPaste && body.expiresAt) setState({ status: "ready", copyPaste: body.copyPaste, expiresAt: body.expiresAt });
    else setState({ status: "error", message: (!number && body?.error === "not_found" ? "O valor da quitação mudou. Atualize a página." : ERRORS[body?.error ?? ""]) ?? "Não foi possível gerar o Pix agora. Tente de novo em instantes." });
  };
  if (state.status === "ready") {
    const until = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(state.expiresAt));
    return <>
      <div className="capp-pay-actions"><CopyButton value={state.copyPaste} label="Copiar Pix copia e cola" className="capp-button" /></div>
      <p className="capp-pay-hint">Abra o app do seu banco, entre em Pix › Pix copia e cola e cole o código. Vale até {until}. A baixa é automática.</p>
    </>;
  }
  return <>
    <div className="capp-pay-actions">
      <button type="button" className={`capp-button${primary ? "" : " is-secondary"}`} onClick={generate} disabled={state.status === "loading"}>
        <QrCode size={16} /> {state.status === "loading" ? "Gerando Pix…" : label}
      </button>
    </div>
    {state.status === "error" && <p className="capp-pay-note" role="alert">{state.message}</p>}
  </>;
}
