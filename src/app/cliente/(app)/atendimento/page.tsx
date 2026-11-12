import { ModalAction } from "@/components/modal-action";
import { MessageCircle, Phone } from "lucide-react";
import { customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { requestFeedback } from "@/app/actions/wave2";
import { dayLong, KIND_LABELS, localDay } from "../format";
import { Stars } from "../progress";
import { SensitiveText } from "../sensitive-text";
import { customerRequestDetails } from "@/lib/customer/request-details";
import { CustomerRequestHistory } from "@/components/customer-request-history";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { PendingSubmit } from "@/components/pending-submit";
import { manageCustomerRequest } from "@/app/actions/request-management";
import { formatDateTime } from "@/lib/ui/labels";
import Link from "next/link";
import { CaseCustomerDecisions } from "@/components/case-followup-customer-decisions";
import { positivePage } from "@/components/list-pagination";
import { BackToAccount } from "../back-to-account";

const ERRORS: Record<string, string> = { invalid: "Escreva a sua mensagem (mínimo 3 letras).", too_many: "Muitos pedidos hoje. Aguarde a resposta.", invalid_session: "Sua sessão terminou. Entre novamente." };

ERRORS.too_large = "O arquivo ultrapassa o limite de 10 MB. Reduza o tamanho e tente novamente.";

/** Service requests to CredMaisPay (renegotiation, second copy, data update, questions). */
export default async function CustomerSupportPage({ searchParams }: { searchParams: Promise<{ compra?: string; assunto?: string; enviado?: string; erro?: string; avaliado?: string; reaberto?: string; anexo?: string; item?: string; anexar?: string; atualizado?: string; reneg_pagina?: string }> }) {
  const token = await customerToken();
  const [overview, params, details] = await Promise.all([requireCustomerOverview(), searchParams, customerRequestDetails(token)]);
  const selected = overview.purchases.find((item) => item.sale_id === params.compra)?.sale_id ?? "";
  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Atendimento</h1><p>Peça uma segunda via, renegocie ou tire dúvidas. A resposta chega por aqui.</p></div>
    <Link href="/cliente/pos-venda" className="capp-back-link action-control">Acompanhar entregas, trocas e devoluções</Link>
    <CaseCustomerDecisions token={token} page={positivePage(params.reneg_pagina)} />
    {params.atualizado && <p className="capp-toast is-good" role="status">Pedido atualizado. O histórico foi preservado.</p>}
    {token && details === null && <p className="capp-toast is-bad" role="alert">Não foi possível carregar o histórico e os anexos. Tente novamente.</p>}
    {params.anexo === "1" && <p className="capp-toast is-good" role="status">Arquivo anexado ao pedido.</p>}
    {params.anexo && params.anexo !== "1" && <p className="capp-toast is-bad" role="alert">{params.anexo === "tipo" ? "Envie foto (JPG ou PNG) ou PDF." : params.anexo === "limite" ? "Limite de 5 arquivos atuais ou 20 versões por pedido." : "Não foi possível anexar. Tente de novo."}</p>}
    {params.avaliado && <p className="capp-toast is-good" role="status">Obrigado pela avaliação!</p>}
    {params.reaberto && <p className="capp-toast is-good" role="status">Pedido reaberto. A CredMaisPay responde em breve.</p>}
    {params.enviado && <p className="capp-toast is-good" role="status">{params.anexo === "1" ? "Pedido enviado com o arquivo. A CredMaisPay confere e responde por aqui." : params.anexar ? "Pedido criado, mas o arquivo não foi anexado. Anexe a foto ou o PDF no pedido abaixo." : "Pedido enviado. A CredMaisPay responde por aqui e pelo WhatsApp ou e-mail."}</p>}
    {params.erro && <p className="capp-toast is-bad" role="alert">{ERRORS[params.erro] ?? "Não foi possível enviar."}</p>}
    <section className="capp-card" id="novo">
      <div className="capp-card-head"><MessageCircle size={18} /><h2>Novo pedido</h2></div>
      <form action="/api/cliente/pedido" method="post" encType="multipart/form-data" className="capp-form capp-request-form">
        <label htmlFor="req-kind">Assunto</label>
        <select id="req-kind" name="kind" defaultValue={params.assunto && params.assunto in KIND_LABELS ? params.assunto : selected ? "renegociacao" : "duvida"}>{Object.entries(KIND_LABELS).filter(([key]) => key !== "nao_reconheco").map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        <label htmlFor="req-sale">Compra (opcional)</label>
        <select id="req-sale" name="sale_id" defaultValue={selected}><option value="">Nenhuma em especial</option>{overview.purchases.map((purchase) => <option key={purchase.sale_id} value={purchase.sale_id}>{purchase.product} · {purchase.store}</option>)}</select>
        <label htmlFor="req-message">Mensagem</label>
        <textarea id="req-message" name="message" rows={4} defaultValue={params.assunto === "comprovante" && params.item ? `Paguei a ${params.item.slice(0, 80)} por fora do app. Envio o comprovante a seguir.` : undefined} required minLength={3} maxLength={2000} placeholder="Ex.: quero renegociar a parcela de dezembro em 2 vezes." />
        <label className="capp-proof-file">Foto ou PDF do comprovante (opcional, até 10 MB)<input type="file" name="file" accept="image/jpeg,image/png,application/pdf" /></label>
        <button className="capp-button" type="submit">Enviar pedido</button>
      </form>
    </section>
    <p className="capp-muted">Respondemos em até 1 dia útil, por aqui e pelo WhatsApp ou e-mail.</p>
    {overview.support && (overview.support.phone || overview.support.email) && <p className="capp-muted"><Phone size={14} className="inline" /> Também pelo {overview.support.phone && <a className="capp-back-link action-control" href={`tel:+55${overview.support.phone.replace(/\D/g, "")}`}>{overview.support.phone}</a>}{overview.support.phone && overview.support.email && " · "}{overview.support.email && <a className="capp-back-link action-control" href={`mailto:${overview.support.email}`}>{overview.support.email}</a>}</p>}
    <section className="capp-section" id="pedidos">
      <div className="capp-section-head"><h2>Meus pedidos</h2></div>
      {overview.requests.length === 0 && <div className="capp-empty"><span><MessageCircle size={30} aria-hidden /></span><strong>Nenhum pedido ainda</strong><small>Quando você pedir algo, a resposta aparece aqui.</small><a href="#novo" className="capp-button is-secondary">Fazer um pedido</a></div>}
      {overview.requests.map((request) => <article key={request.id} className="capp-card">
        <div className="capp-installment-head"><strong>{KIND_LABELS[request.kind] ?? request.kind}</strong><span className={`capp-pill ${request.status === "open" ? "is-info" : "is-good"}`}>{request.status === "open" ? "Aguardando" : request.status === "answered" ? "Respondido" : request.status === "cancelled" ? "Cancelado" : "Encerrado"}</span></div>
        <p className="capp-muted">Protocolo #{request.id.slice(0, 8).toUpperCase()} · {dayLong(localDay(request.created_at))}{request.protocol ? ` · compra ${request.protocol}` : ""}</p>
        <p><SensitiveText>{request.message}</SensitiveText></p>
        {request.response && <p className="capp-answer"><strong>CredMaisPay:</strong> <SensitiveText>{request.response}</SensitiveText></p>}
        <CustomerRequestHistory events={details?.events.filter((event) => event.request_id === request.id) ?? []} customer />
        <div className="request-attachments">{details?.attachments.filter((file) => file.request_id === request.id).map((file, index) => <article key={file.id}><p><strong>{file.mime_type === "application/pdf" ? "PDF" : "Imagem"} {index + 1}</strong> · {Math.ceil(Number(file.file_size_bytes) / 1024)} KB{file.superseded_by ? " · Versão anterior" : " · Atual"}</p>{file.storage_removed_at ? <p className="capp-muted">Arquivo removido pela política de retenção em {formatDateTime(file.storage_removed_at)}. O histórico foi preservado.</p> : <a className="capp-button is-secondary" href={`/api/cliente/anexo/${file.id}`} target="_blank" rel="noreferrer">Abrir ou baixar arquivo</a>}{!file.storage_removed_at && !file.superseded_by && request.status !== "cancelled" && <ModalAction label="Enviar versão corrigida" title="Enviar versão corrigida" triggerClassName="capp-button is-secondary"><form action="/api/cliente/anexo" method="post" encType="multipart/form-data" className="capp-form"><input type="hidden" name="request_id" value={request.id} /><input type="hidden" name="previous_id" value={file.id} /><label>Arquivo corrigido (foto ou PDF, até 10 MB)<input type="file" name="file" accept="image/jpeg,image/png,application/pdf" required /></label><p className="capp-muted">O arquivo anterior permanece no histórico.</p><PendingSubmit className="capp-button is-secondary" pendingLabel="Enviando…">Enviar versão corrigida</PendingSubmit></form></ModalAction>}</article>)}</div>
        {(request.status === "open" || request.status === "answered") && <ActionMenu title="Ações do pedido"><form action={manageCustomerRequest} className="capp-form"><input type="hidden" name="id" value={request.id} /><input type="hidden" name="operation" value="comment" /><label htmlFor={`complement-${request.id}`}>Complementar mensagem</label><textarea id={`complement-${request.id}`} name="message" rows={3} minLength={3} maxLength={2000} required /><PendingSubmit className="capp-button is-secondary">Enviar complemento</PendingSubmit></form>{request.status === "open" && !request.responded_at && <ConfirmAction action={manageCustomerRequest} hidden={{ id: request.id, operation: "cancel" }} label="Cancelar pedido" warning="O pedido sairá da fila de atendimento. As mensagens e os anexos permanecerão no histórico." confirmLabel="Confirmo o cancelamento deste pedido" />}</ActionMenu>}
        {request.status !== "cancelled" && <form action="/api/cliente/anexo" method="post" encType="multipart/form-data" className="capp-attach">
          <input type="hidden" name="request_id" value={request.id} />
          <label>Anexar comprovante ou documento (foto ou PDF)<input type="file" name="file" accept="image/jpeg,image/png,application/pdf" required /></label>
          <button className="capp-button is-secondary" type="submit">Enviar arquivo</button>
        </form>}
        {request.status !== "open" && <ModalAction label="Avaliar ou reabrir" title="Avaliar ou reabrir o atendimento" triggerClassName="capp-button is-secondary">
          <form action={requestFeedback} className="capp-form">
            <input type="hidden" name="id" value={request.id} />
            <input type="hidden" name="reopen" value="false" />
            <Stars name="stars" legend="Como foi o atendimento?" required />
            <button className="capp-button is-secondary" type="submit">Enviar avaliação</button>
          </form>
          <form action={requestFeedback} className="capp-form">
            <input type="hidden" name="id" value={request.id} />
            <input type="hidden" name="reopen" value="true" />
            <label htmlFor={`reopen-${request.id}`}>Não resolveu? Explique e reabra</label>
            <textarea id={`reopen-${request.id}`} name="message" rows={2} required minLength={3} maxLength={1000} />
            <button className="capp-button is-secondary" type="submit">Reabrir pedido</button>
          </form>
        </ModalAction>}
      </article>)}
    </section>
  </>;
}
