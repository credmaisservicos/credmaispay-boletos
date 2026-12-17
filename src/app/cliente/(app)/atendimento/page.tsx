import { ModalAction } from "@/components/modal-action";
import { MessageCircle, Phone, ChevronRight } from "lucide-react";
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
import { NewRequestForm } from "./new-request-form";
import { REQUEST_ERRORS } from "./request-errors";
import { requestThreadHref } from "../navigation.mjs";

const ERRORS = REQUEST_ERRORS;

/** Service requests to CredCompras (renegotiation, second copy, data update, questions). */
export default async function CustomerSupportPage({ searchParams }: { searchParams: Promise<{ compra?: string; assunto?: string; enviado?: string; erro?: string; avaliado?: string; reaberto?: string; anexo?: string; item?: string; anexar?: string; pedido?: string; voltar_historico?: string; atualizado?: string; reneg_pagina?: string }> }) {
  const token = await customerToken();
  const [overview, params, details] = await Promise.all([requireCustomerOverview(), searchParams, customerRequestDetails(token)]);
  const selected = overview.purchases.find((item) => item.sale_id === params.compra)?.sale_id ?? "";
  const sentRequest = params.enviado ? overview.requests.find((item) => item.id === params.pedido) : undefined;
  const secondCopy = params.assunto === "segunda_via";
  const defaultKind = params.assunto && params.assunto !== "nao_reconheco" && Object.hasOwn(KIND_LABELS, params.assunto) ? params.assunto : selected ? "renegociacao" : "duvida";
  const paymentLabel = typeof params.item === "string" ? params.item.slice(0, 80) : "";
  const message = secondCopy && paymentLabel ? `Preciso da segunda via do boleto para este pagamento (${paymentLabel}).`
    : params.assunto === "comprovante" && paymentLabel ? `Paguei a ${paymentLabel} por fora do app. Envio o comprovante a seguir.` : params.assunto === "duvida" && selected && paymentLabel ? `Tenho uma dúvida sobre este pagamento (${paymentLabel}).` : undefined;
  return <>
    {selected && !params.voltar_historico ? <Link href={`/cliente/compras/${selected}`} className="capp-back-link action-control">Voltar à compra</Link> : <BackToAccount history={params.voltar_historico} />}<div className="capp-page-heading"><h1 className="capp-title">Atendimento</h1></div>
    <nav aria-label="Atalhos de atendimento" className="capp-pay-actions">
      <a href="#novo" className="capp-button">Novo pedido</a><a href="#pedidos" className="capp-button is-secondary">Meus pedidos</a>
    </nav>
    {params.atualizado && <p className="capp-toast is-good" role="status">Pedido atualizado. O histórico foi preservado.</p>}
    {token && details === null && <p className="capp-toast is-bad" role="alert">Não foi possível carregar o histórico e os anexos. Tente novamente.</p>}
    {!params.enviado && params.anexo === "1" && <p className="capp-toast is-good" role="status">Arquivo anexado ao pedido.</p>}
    {!params.enviado && params.anexo && params.anexo !== "1" && <p className="capp-toast is-bad" role="alert">{params.anexo === "tipo" ? "Envie foto (JPG ou PNG) ou PDF." : params.anexo === "limite" ? "Limite de 5 arquivos atuais ou 20 versões por pedido." : "Não foi possível anexar. Tente de novo."}</p>}
    {params.avaliado && <p className="capp-toast is-good" role="status">Obrigado pela avaliação!</p>}
    {params.reaberto && <p className="capp-toast is-good" role="status">Pedido reaberto. A CredCompras responde em breve.</p>}
    {params.enviado && <section id="confirmacao" className="capp-card scroll-mt-28" aria-label="Confirmação do pedido"><p className="capp-toast is-good" role="status">{params.anexo === "1" ? "Pedido enviado com o arquivo. A CredCompras confere e responde por aqui." : params.anexar ? "Pedido criado. Anexe a foto ou o PDF ao abrir seu pedido." : "Pedido enviado. A CredCompras responde por aqui e pelo WhatsApp ou e-mail."}{sentRequest && <> Protocolo #{sentRequest.id.slice(0, 8).toUpperCase()}.</>}</p>{params.anexo && params.anexo !== "1" && <p className="capp-toast is-bad" role="alert">{ERRORS[params.anexo] ?? "Não foi possível anexar o arquivo."}</p>}<Link href={requestThreadHref(sentRequest ? sentRequest.id : undefined)} className="capp-button is-secondary">{params.anexar ? "Abrir pedido para anexar" : "Acompanhar pedido"}</Link></section>}
    {params.erro && <p className="capp-toast is-bad" role="alert">{ERRORS[params.erro] ?? "Não foi possível enviar."}</p>}
    <section className="capp-card scroll-mt-28" id="novo">
      <div className="capp-card-head"><MessageCircle size={18} aria-hidden /><h2>{secondCopy ? "Pedir segunda via de boleto" : "Novo pedido"}</h2></div>
      {secondCopy && <p className="capp-muted">Confira a compra e informe qual parcela precisa do boleto.</p>}
      <NewRequestForm key={JSON.stringify([defaultKind, selected, paymentLabel])} kinds={Object.entries(KIND_LABELS).filter(([key]) => key !== "nao_reconheco")} purchases={overview.purchases.map((purchase) => ({ sale_id: purchase.sale_id, label: `${purchase.product} · ${purchase.store}` }))}
        defaultKind={defaultKind} defaultSale={selected}
        defaultMessage={message} />
    </section>
    <p className="capp-muted">Respondemos em até 1 dia útil, por aqui e pelo WhatsApp ou e-mail.</p>
    <CaseCustomerDecisions token={token} page={positivePage(params.reneg_pagina)} />
    <section className="capp-section scroll-mt-28" id="pedidos">
      <div className="capp-section-head"><h2>Meus pedidos</h2></div>
      {overview.requests.length === 0 && <div className="capp-empty"><span><MessageCircle size={30} aria-hidden /></span><strong>Nenhum pedido ainda</strong><small>Quando você pedir algo, a resposta aparece aqui.</small><a href="#novo" className="capp-button is-secondary">Fazer um pedido</a></div>}
      {overview.requests.map((request) => <article key={request.id} id={`pedido-${request.id}`} className="capp-card scroll-mt-28">
        <div className="capp-installment-head"><strong>{KIND_LABELS[request.kind] ?? request.kind}</strong><span className={`capp-pill ${request.status === "open" ? "is-info" : "is-good"}`}>{request.status === "open" ? "Aguardando" : request.status === "answered" ? "Respondido" : request.status === "cancelled" ? "Cancelado" : "Encerrado"}</span></div>
        <p className="capp-muted">Protocolo #{request.id.slice(0, 8).toUpperCase()} · {dayLong(localDay(request.created_at))}{request.protocol ? ` · compra ${request.protocol}` : ""}</p>
        <p><SensitiveText>{request.message}</SensitiveText></p>
        {request.response && <p className="capp-answer"><strong>CredCompras:</strong> <SensitiveText>{request.response}</SensitiveText></p>}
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
    <details className="capp-card capp-fold">
      <summary>Outros canais e serviços <ChevronRight size={18} aria-hidden /></summary>
      <div className="capp-fold-body">
        <Link href={selected ? `/cliente/pos-venda?compra=${selected}` : "/cliente/pos-venda"} className="capp-back-link action-control">Acompanhar entregas, trocas e devoluções</Link>
        {overview.support && (overview.support.phone || overview.support.email) && <p className="capp-muted"><Phone size={14} className="inline" aria-hidden /> Também pelo {overview.support.phone && <a className="capp-back-link action-control" href={`tel:+55${overview.support.phone.replace(/\D/g, "")}`}>{overview.support.phone}</a>}{overview.support.phone && overview.support.email && " · "}{overview.support.email && <a className="capp-back-link action-control" href={`mailto:${overview.support.email}`}>{overview.support.email}</a>}</p>}
      </div>
    </details>
  </>;
}
