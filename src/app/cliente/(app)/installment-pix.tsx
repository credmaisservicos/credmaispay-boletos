"use client";

import { useState } from "react";
import { QrCode } from "lucide-react";
import { PixCode } from "./pix-code";

const ERRORS: Record<string, string> = {
  session: "Entre com seu CPF para gerar o Pix.",
  has_boleto: "Esta parcela já tem boleto. Use o código do boleto abaixo.",
  boleto_replacement_failed: "O Pix não foi gerado porque não foi possível confirmar o cancelamento dos boletos. Atualize a compra antes de pagar.",
  not_found: "Esta parcela não pode ser paga por Pix agora.",
};

/** "Pagar com Pix" for one installment (or agreement installment), or for the early payoff of the purchase when
 * no number is given: asks the server for the charge and shows the QR code and the copy-and-paste code. */
type Props = {
  saleId?: string; number?: number; agreement?: boolean; /** Portal link route (default: the app routes). */ endpoint?: string;
  primary: boolean; label?: string; /** What is being paid, kept with the copied code for the offline page. */ item?: string;
  existingBoleto?: boolean; buttonClassName?: string;
  /** Re-read the page until the payment arrives (off in the portal, where each read counts as a visit). */ poll?: boolean;
};

export function InstallmentPix(props: Props) {
  return <ChargePix key={`${props.endpoint ?? "app"}:${props.saleId ?? ""}:${props.agreement === true}:${props.number ?? "payoff"}:${props.existingBoleto === true}`} {...props} />;
}

function ChargePix({ saleId, number, agreement, endpoint, primary, label = "Pagar com Pix", item = "Pix", poll = true, existingBoleto, buttonClassName }: Props) {
  const [state, setState] = useState<{ status: "idle" | "loading" | "error"; message?: string } | { status: "ready"; copyPaste: string; expiresAt: string }>({ status: "idle" });
  const generate = async () => {
    setState({ status: "loading" });
    const url = endpoint ?? (number ? "/api/cliente/pix" : "/api/cliente/quitacao");
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sale_id: saleId, number, agreement: agreement === true, ...(existingBoleto ? { existing_boleto: true } : {}) }) }).catch(() => null);
    const body = await response?.json().catch(() => null) as { copyPaste?: string; expiresAt?: string; error?: string } | null;
    if (response?.ok && body?.copyPaste && body.expiresAt && Date.parse(body.expiresAt) > Date.now()) setState({ status: "ready", copyPaste: body.copyPaste, expiresAt: body.expiresAt });
    else setState({ status: "error", message: (!number && body?.error === "not_found" ? "O valor da quitação mudou. Atualize a página." : ERRORS[body?.error ?? ""]) ?? "Não foi possível gerar o Pix agora. Tente de novo em instantes." });
  };
  if (state.status === "ready") {
    return <PixCode key={state.copyPaste} copyPaste={state.copyPaste} expiresAt={state.expiresAt} item={item} poll={poll} regenerate={generate} />;
  }
  return <>
    <div className="capp-pay-actions">
      <button type="button" className={buttonClassName ?? `capp-button${primary ? "" : " is-secondary"}`} onClick={generate} disabled={state.status === "loading"}>
        <QrCode size={16} aria-hidden /> {state.status === "loading" ? "Gerando Pix…" : label}
      </button>
    </div>
    {state.status === "error" && <p className="capp-pay-note" role="alert">{state.message}</p>}
  </>;
}
