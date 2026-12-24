"use client";

import { useActionState } from "react";
import { Mail, Maximize2, MessageCircle, QrCode } from "lucide-react";
import { shareSaleLinks, type SaleLinksState } from "@/app/actions/ux-wave";
import { ModalAction } from "@/components/modal-action";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";

/**
 * The contract link can be opened from a QR code or sent to a registered WhatsApp or email.
 */
export function SaleLinksPanel({ saleId, hasPhone, hasEmail, phoneHint, emailHint, initialUrl, hasActiveLink }: { saleId: string; hasPhone: boolean; hasEmail: boolean; phoneHint?: string; emailHint?: string; initialUrl?: string; hasActiveLink: boolean }) {
  const [state, action, pending] = useActionState<SaleLinksState, FormData>(shareSaleLinks, { url: initialUrl });
  const active = Boolean(state.url || hasActiveLink);
  return <div className="sale-links request-contract-links">
    {state.url && <div className="request-contract-qr">
      <PixQr value={state.url} label="QR code do link do contrato" />
      <div><strong>Abra o contrato no celular</strong>
        <p>O cliente aponta a câmera para ler e aceitar.</p>
        <div className="chronicle-header-actions">
          <ModalAction label={<><Maximize2 size={16} aria-hidden /> Ampliar QR</>} title="QR code do contrato em tela cheia" triggerClassName="chronicle-button" wide>
            <div className="request-qr-dialog"><PixQr value={state.url} label="QR code do link do contrato" /><p>Aponte a câmera do celular para abrir o contrato.</p></div>
          </ModalAction>
          <CopyButton value={state.url} label="Copiar link" />
        </div>
      </div>
    </div>}
    {pending && <p className="form-microcopy" role="status">Aguarde…</p>}
    {state.message && <p className={state.sent ? "info-banner" : "status-explainer"} role="status">{state.message}</p>}
    <p className="status-explainer">{state.url ? "Reenviar usa o mesmo link que aparece no QR. Você pode invalidá-lo ao gerar um novo." : hasActiveLink ? "Já existe um link ativo que não está aberto neste aparelho. Confirme a substituição antes de enviar ou gerar outro." : "O QR e a mensagem usam o mesmo link para o cliente abrir e aceitar o contrato."}</p>
    <div className="chronicle-header-actions">
      {active ? <ModalAction key={state.url ?? "pending-link"} label="Substituir link e gerar QR" triggerClassName="chronicle-button">
        <form action={action}>
          <input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="qr" />
          {state.message && <p className="info-banner" role="status">{state.message}</p>}
          <label className="cancel-confirm"><input type="checkbox" name="replace" value="yes" required /> Confirmo que o link anterior deixará de funcionar</label>
          <div><button className="chronicle-button" data-primary type="submit" disabled={pending}><QrCode size={16} aria-hidden /> Gerar novo QR</button></div>
        </form>
        </ModalAction>
        : <form action={action}><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="send" value="qr" />
          <button className="chronicle-button" data-primary type="submit" disabled={pending}><QrCode size={16} aria-hidden /> Mostrar QR do contrato</button></form>}
      {(hasPhone || hasEmail) && <ModalAction label={active ? "Enviar ou reenviar link" : "Enviar link do contrato"} triggerClassName="chronicle-button">
        <form action={action}>
          <input type="hidden" name="sale_id" value={saleId} />
          {state.message && <p className={state.sent ? "info-banner" : "form-error"} role="status">{state.message}</p>}
          {(phoneHint || emailHint) && <p className="form-microcopy">Contatos cadastrados · {[phoneHint, emailHint].filter(Boolean).join(" · ")}</p>}
          {hasActiveLink && !state.url && <label className="cancel-confirm"><input type="checkbox" name="replace" value="yes" required /> Confirmo que o link anterior deixará de funcionar</label>}
          <div className="chronicle-header-actions">
            {hasPhone && <button className="chronicle-button" data-primary type="submit" name="send" value="whatsapp" disabled={pending}><MessageCircle size={16} aria-hidden /> Enviar por WhatsApp</button>}
            {hasEmail && <button className="chronicle-button" data-primary={!hasPhone || undefined} type="submit" name="send" value="email" disabled={pending}><Mail size={16} aria-hidden /> Enviar por e-mail</button>}
          </div>
        </form>
      </ModalAction>}
    </div>
  </div>;
}
