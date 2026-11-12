"use client";

import { useActionState, useRef } from "react";
import { Maximize2, MessageCircle, QrCode, X } from "lucide-react";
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
  // Full-screen QR for the customer's camera: a modal dialog (Esc closes, focus stays inside); the page refresh keeps it open.
  const fullscreen = useRef<HTMLDialogElement>(null);
  return <div className="sale-links">
    {state.url ? <div className="pix-box">
      <PixQr value={state.url} label="QR code do link do contrato" />
      <small className="text-muted">O cliente aponta a câmera do celular, abre o link, lê e aceita o contrato.</small>
      <div className="inline-actions"><button type="button" className="button-secondary" onClick={() => fullscreen.current?.showModal()}><Maximize2 size={16} aria-hidden /> Mostrar QR em tela cheia</button><CopyButton value={state.url} label="Copiar link" /></div>
      <dialog ref={fullscreen} className="qr-fullscreen" aria-label="QR code do contrato em tela cheia">
        <PixQr value={state.url} label="QR code do link do contrato" />
        <p>Aponte a câmera do celular para abrir o contrato.</p>
        <form method="dialog"><button type="submit" className="button-primary" autoFocus><X size={16} aria-hidden /> Fechar</button></form>
      </dialog>
    </div> : <p className="form-microcopy">Gere o QR code para o cliente aceitar o contrato no celular dele.</p>}
    {state.message && <p className={state.sent ? "info-banner" : "status-explainer"} role="status">{state.message}</p>}
    <div className="inline-actions">
      <form action={action}><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="qr" />
        <button className="button-secondary" type="submit" disabled={pending}><QrCode size={16} aria-hidden /> {state.url ? "Gerar novo QR" : "Mostrar QR do contrato"}</button></form>
      {hasPhone && <form action={action}><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="whatsapp" />
        <button className="button-primary" type="submit" disabled={pending}><MessageCircle size={16} aria-hidden /> {pending ? "Enviando…" : "Enviar contrato e Pix por WhatsApp"}</button></form>}
    </div>
    <small className="text-muted">Cada novo link desativa o anterior (inclusive o da mensagem de boas-vindas).</small>
  </div>;
}
