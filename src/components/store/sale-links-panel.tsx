"use client";

import { useActionState, useRef } from "react";
import { Mail, Maximize2, MessageCircle, QrCode, X } from "lucide-react";
import { shareSaleLinks, type SaleLinksState } from "@/app/actions/ux-wave";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";

/**
 * The contract link can be opened from a QR code or sent to a registered WhatsApp or email.
 */
export function SaleLinksPanel({ saleId, hasPhone, hasEmail, phoneHint, emailHint, initialUrl, hasActiveLink }: { saleId: string; hasPhone: boolean; hasEmail: boolean; phoneHint?: string; emailHint?: string; initialUrl?: string; hasActiveLink: boolean }) {
  const [state, action, pending] = useActionState<SaleLinksState, FormData>(shareSaleLinks, { url: initialUrl });
  const active = Boolean(state.url || hasActiveLink);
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
    </div> : null}
    {pending && <p className="form-microcopy" role="status">Aguarde…</p>}
    {state.message && <p className={state.sent ? "info-banner" : "status-explainer"} role="status">{state.message}</p>}
    <p className="status-explainer">{state.url ? "Reenviar usa o mesmo link que aparece no QR. Você pode invalidá-lo ao gerar um novo." : hasActiveLink ? "Já existe um link ativo que não está aberto neste aparelho. Confirme a substituição antes de enviar ou gerar outro." : "O QR e a mensagem usam o mesmo link para o cliente abrir e aceitar o contrato."}</p>
    <div className="inline-actions">
      {active ? <form action={action}><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="qr" />
        <label className="cancel-confirm"><input type="checkbox" name="replace" value="yes" required /> {state.url ? "Confirmo que o link atual deixará de funcionar" : "Confirmo que o link anterior deixará de funcionar"}</label>
        <button className="button-secondary" type="submit" disabled={pending}><QrCode size={16} aria-hidden /> Substituir link e gerar QR</button></form>
        : !state.url && <form action={action}><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="qr" />
          <button className="button-secondary" type="submit" disabled={pending}><QrCode size={16} aria-hidden /> Mostrar QR do contrato</button></form>}
      {(hasPhone || hasEmail) && <form action={action}><input type="hidden" name="sale_id" value={saleId} />
        {hasActiveLink && !state.url && <label className="cancel-confirm"><input type="checkbox" name="replace" value="yes" required /> Confirmo que o link anterior deixará de funcionar</label>}
        <div className="inline-actions">
          {hasPhone && <button className="button-primary" type="submit" name="send" value="whatsapp" disabled={pending}><MessageCircle size={16} aria-hidden /> Enviar link por WhatsApp</button>}
          {hasEmail && <button className={hasPhone ? "button-secondary" : "button-primary"} type="submit" name="send" value="email" disabled={pending}><Mail size={16} aria-hidden /> Enviar link por e-mail</button>}
        </div>
        {(phoneHint || emailHint) && <p className="form-microcopy">Contatos cadastrados: {[phoneHint, emailHint].filter(Boolean).join(" · ")}</p>}
      </form>}
    </div>
  </div>;
}
