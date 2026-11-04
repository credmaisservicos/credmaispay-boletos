"use client";

import { useActionState } from "react";
import { MessageCircle, QrCode } from "lucide-react";
import { shareSaleLinks, type SaleLinksState } from "@/app/actions/ux-wave";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";

/**
 * Contract acceptance on the customer's phone: a new customer link shown as a QR code (the customer opens it,
 * reads and accepts the contract, and can pay the entry there too), and the same link plus the entry Pix sent
 * to the customer's WhatsApp by CredMaisPay. The page refresh keeps the QR on screen.
 */
export function SaleLinksPanel({ saleId, hasPhone }: { saleId: string; hasPhone: boolean }) {
  const [state, action, pending] = useActionState<SaleLinksState, FormData>(shareSaleLinks, {});
  return <div className="sale-links">
    {state.url ? <div className="pix-box">
      <PixQr value={state.url} label="QR code do link do contrato" />
      <small className="text-muted">O cliente aponta a câmera do celular, abre o link, lê e aceita o contrato.</small>
      <div className="inline-actions"><CopyButton value={state.url} label="Copiar link" /></div>
    </div> : <p className="form-microcopy">Gere o QR code para o cliente aceitar o contrato no celular dele.</p>}
    {state.message && <p className={state.sent ? "info-banner" : "status-explainer"} role="status">{state.message}</p>}
    <div className="inline-actions">
      <form action={action}><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="qr" />
        <button className="button-secondary" type="submit" disabled={pending}><QrCode size={14} /> {state.url ? "Gerar novo QR" : "Mostrar QR do contrato"}</button></form>
      {hasPhone && <form action={action}><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="whatsapp" />
        <button className="button-primary" type="submit" disabled={pending}><MessageCircle size={14} /> {pending ? "Enviando…" : "Enviar contrato e Pix por WhatsApp"}</button></form>}
    </div>
    <small className="text-muted">Cada novo link desativa o anterior (inclusive o da mensagem de boas-vindas).</small>
  </div>;
}
