import { PendingSubmit } from "@/components/pending-submit";
import { ShieldCheck } from "lucide-react";
import { confirmVerificationCode, sendVerificationCode } from "@/app/actions/flow";
import { formatDateTime, isFutureInstant } from "@/lib/ui/labels";

export type VerificationRow = { channel: string; destination_hint: string; created_at: string; expires_at: string; verified_at: string | null; attempts: number };

const ERRORS: Record<string, string> = {
  verificacao: "Não foi possível gerar o código agora.",
  "verificacao-limite": "Muitos códigos na última hora. Aguarde um pouco.",
  "verificacao-envio": "Não foi possível enviar o código (WhatsApp desconectado e cliente sem e-mail).",
  codigo: "Código incorreto. Confira com o cliente.",
  "codigo-expirado": "O código expirou. Envie outro.",
  "codigo-bloqueado": "Tentativas esgotadas. Envie outro código.",
};

/** Confirms the phone/e-mail belongs to the customer: a 6-digit code goes to them, the store types it. */
export function VerificationCard({ applicationId, rows, canSend, query }: { applicationId: string; rows: VerificationRow[]; canSend: boolean; query: { codigo?: string; verificado?: string; erro?: string } }) {
  const verified = rows.find((row) => row.verified_at);
  const pending = !verified ? rows.find((row) => isFutureInstant(row.expires_at)) : undefined;
  return <section className="detail-card" id="verificacao">
    <h2><ShieldCheck size={15} className="mr-1 inline" />Verificação do cliente</h2>
    {verified ? <p className="sale-complete-note !mb-0"><ShieldCheck size={15} /> Cliente confirmou o código em {formatDateTime(verified.verified_at!)} ({verified.destination_hint}).</p>
      : <p>Envie um código ao celular (WhatsApp) e ao e-mail do cliente e digite o que ele receber. Confirma que o contato é dele.</p>}
    {query.codigo && !verified && <div className="info-banner" role="status">Código enviado por {query.codigo === "whatsapp" ? "WhatsApp" : "e-mail"}. Peça ao cliente para informar.</div>}
    {query.verificado && <div className="info-banner" role="status">Cliente verificado.</div>}
    {query.erro && ERRORS[query.erro] && <div className="form-error" role="alert">{ERRORS[query.erro]}</div>}
    {!verified && canSend && <div className="grid gap-2">
      {pending && <form action={confirmVerificationCode} className="inline-actions">
        <input type="hidden" name="application_id" value={applicationId} />
        <label className="screen-reader-only" htmlFor="verify-code">Código</label>
        <input id="verify-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required placeholder="000000" className="verify-code" />
        <PendingSubmit className="button-primary">Confirmar código</PendingSubmit>
      </form>}
      <form action={sendVerificationCode}><input type="hidden" name="application_id" value={applicationId} /><button className="button-secondary" type="submit">{pending ? "Enviar outro código" : "Enviar código ao cliente"}</button></form>
      {pending && <p className="form-microcopy">Enviado para {pending.destination_hint} · vale até {formatDateTime(pending.expires_at)}.</p>}
    </div>}
  </section>;
}
