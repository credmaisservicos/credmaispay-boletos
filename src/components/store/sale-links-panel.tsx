"use client";

import { useActionState, useRef } from "react";
import { Mail, Maximize2, MessageCircle, QrCode, X } from "lucide-react";
import { shareSaleLinks, type SaleLinksState } from "@/app/actions/ux-wave";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";

/**
 * Contract acceptance on the customer's phone: a new customer link shown as a QR code (the customer opens it,
 * reads and accepts the contract, and can pay the entry there too), and the same link plus the entry Pix sent
 * to the customer's WhatsApp by CredMaisPay. The page refresh keeps the QR on screen.
 */
export function SaleLinksPanel({ saleId, hasPhone, hasEmail, initialUrl, hasActiveLink }: { saleId: string; hasPhone: boolean; hasEmail: boolean; initialUrl?: string; hasActiveLink: boolean }) {
  const [state, action, pending] = useActionState<SaleLinksState, FormData>(shareSaleLinks, { url: initialUrl });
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
    <p className="status-explainer">{state.url ? "Reenviar usa o mesmo link que aparece no QR. Você pode invalidá-lo ao gerar um novo." : hasActiveLink ? "Já existe um link ativo que não está aberto neste aparelho. Confirme a substituição antes de enviar ou gerar outro." : "O QR e a mensagem usam o mesmo link para o cliente abrir e aceitar o contrato."}</p>
    <div className="inline-actions">
      {hasActiveLink ? <form action={action}><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="qr" />
        <label className="cancel-confirm"><input type="checkbox" name="replace" value="yes" required /> {state.url ? "Confirmo que o link atual deixará de funcionar" : "Confirmo que o link anterior deixará de funcionar"}</label>
        <button className="button-secondary" type="submit" disabled={pending}><QrCode size={16} aria-hidden /> Substituir link e gerar QR</button></form>
        : !state.url && <form action={action}><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="qr" />
          <button className="button-secondary" type="submit" disabled={pending}><QrCode size={16} aria-hidden /> Mostrar QR do contrato</button></form>}
      {(hasPhone || hasEmail) && <form action={action}><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="whatsapp" />
        {hasActiveLink && !state.url && <label className="cancel-confirm"><input type="checkbox" name="replace" value="yes" required /> Confirmo que o link anterior deixará de funcionar</label>}
        <button className="button-primary" type="submit" disabled={pending}>{hasPhone ? <MessageCircle size={16} aria-hidden /> : <Mail size={16} aria-hidden />} {pending ? "Enviando…" : state.url ? "Reenviar link atual" : "Enviar link ao cliente"}</button></form>}
    </div>
  </div>;
}
