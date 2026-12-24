import "./operator-application-detail.css";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { customerComparisonHref, SIMILARITY_LABELS } from "@/lib/operator/customer-similarity";
import { ApplicationManagementMenu } from "@/components/application-management-menu";
import Link from "next/link";
import {
  ArrowLeft,
  FileSearch,
  FileText,
  IdCard,
  ListOrdered,
  MessageSquare,
  Phone,
  ShieldAlert,
  SkipForward,
  UserCheck,
} from "lucide-react";
import { startApplicationReview } from "@/app/actions/applications";
import { type OperatorApplicationDetailQuery } from "@/lib/operator/load-application";
import { ReversalNotice } from "@/components/billing/reverse-payment-form";
import { ApplicationStatus } from "@/components/ui";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { assignApplication } from "@/app/actions/improvements";
import { setApplicationPriorityOnSheet } from "@/app/actions/application-detail";
import { DetailNavigation } from "./tab-hash-redirect";
import { NextStepCard } from "@/components/store/next-step-card";
import { formatCents, formatCpf, formatDateTime, formatDay, waitLabel } from "@/lib/ui/labels";
import {
  AdminBadge,
  AdminMetric,
  AdminMetrics,
  AdminPanel,
  AdminScreen,
  AdminTool,
  AdminToolbar,
  AdminToolSeparator,
} from "@/components/operator/admin-ui";
import { loadDetailView } from "./detail-view";
import { AnalysisTab } from "./analysis-tab";
import { SaleTab } from "./sale-tab";
import { AdvanceTab } from "./advance-tab";
import { BillingTab } from "./billing-tab";
import { ConversationTab } from "./conversation-tab";
import { HistoryTab } from "./history-tab";

export default async function OperatorApplicationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<OperatorApplicationDetailQuery>;
}) {
  const view = await loadDetailView({
    params,
    searchParams,
  });
  const {
    user,
    application,
    query,
    customer,
    store,
    assignment,
    similarity,
    canCredit,
    tabs,
    tab,
    inReview,
    waitingStore,
    canDecide,
    singleMode,
    restriction,
    linkedLate,
    erro,
    boleto,
    baixa,
    cancelado,
    entrada,
    queueReturn,
    company,
    analysisHref,
    similarityGroups,
    nextId,
    receivedAt,
    prioritized,
    storeLine,
    tabHref,
    analysisAnchor,
    operatorWorkflow,
    sequenceHref,
  } = view;
  return (
    <DetailNavigation current={tab} available={tabs.map(([name]) => name)} queueReturn={queueReturn}>
      <AdminScreen>
        <div className="osd-page">
          {canCredit && application.status === "submitted" && (
            <form id="sd-start-review" action={startApplicationReview} hidden>
              <input type="hidden" name="application_id" value={application.id} />
            </form>
          )}
          <AdminToolbar
            eyebrow={`${application.protocol} · ${store?.name ?? "Loja"}`}
            title={company?.legal_name ?? customer.full_name}
            subtitle={
              <span className="osd-statuses">
                <ApplicationStatus status={application.status} />
                {application.customer_waiting && application.status === "submitted" && (
                  <AdminBadge tone="warning">Cliente na loja</AdminBadge>
                )}
                {prioritized && <AdminBadge tone="info">Prioridade</AdminBadge>}
                {assignment && (
                  <AdminBadge tone={assignment.user_id === user.id ? "success" : "neutral"}>
                    {assignment.user_id === user.id ? "Com você" : "Com outro operador"}
                  </AdminBadge>
                )}
                <span>
                  recebida {formatDateTime(receivedAt)} ({waitLabel(receivedAt)})
                </span>
              </span>
            }
          >
            <AdminTool icon={<ArrowLeft />} label="Voltar" href={queueReturn} />
            <AdminToolSeparator />
            {(inReview || waitingStore) && (
              <AdminTool
                primary
                icon={<FileSearch />}
                label={waitingStore ? "Ver pendência" : "Conferir documentos"}
                href={analysisAnchor(waitingStore ? "pendencia" : "documentos")}
              />
            )}
            {canCredit && application.status === "submitted" && (
              <AdminTool form="sd-start-review" icon={<UserCheck />} label="Assumir análise" />
            )}
            {canDecide && (
              <AdminTool icon={<FileText />} label="Pedir documentos" href={`${tabHref("analise")}&pedir=documentos#analise`} />
            )}
            {canCredit && inReview && <AdminTool icon={<ListOrdered />} label="Em sequência" href={sequenceHref} />}
            <AdminToolSeparator />
            {!company && canCredit && <AdminTool icon={<IdCard />} label="Visão do CPF" href={cpfHref(customer.cpf)} />}
            {nextId && <AdminTool icon={<SkipForward />} label="Próxima da fila" href={analysisHref} />}
          </AdminToolbar>
          {query.gestao && (
            <p className="info-banner" role="status">
              Proposta atualizada.
            </p>
          )}
          {query.erro === "gestao" && (
            <p className="form-error" role="alert">
              Não foi possível concluir. Só propostas encerradas podem ser arquivadas; descarte exige rascunho sem histórico enviado. Para
              duplicar, restaure primeiro o cadastro do cliente.
            </p>
          )}
          {application.archived_at && (
            <p className="info-banner" role="status">
              Proposta arquivada. Contratos, cobranças e saldos permanecem disponíveis.
            </p>
          )}
          {application.discarded_at && (
            <p className="info-banner" role="status">
              Rascunho descartado. Restaure pelo menu Ações antes de continuar.
            </p>
          )}

          <AdminPanel title="Proposta recebida" className="osd-offer-panel">
            <AdminMetrics>
              <AdminMetric
                label={application.proposed_cash_price_cents != null ? "Preço no crediário" : "Valor da venda"}
                value={
                  application.proposed_sale_amount_cents == null
                    ? "valor a definir com a loja"
                    : formatCents(application.proposed_sale_amount_cents)
                }
              />
              <AdminMetric
                label="Entrada"
                value={Number(application.proposed_entry_cents) > 0 ? formatCents(application.proposed_entry_cents) : "Sem entrada"}
              />
              <AdminMetric
                label="Parcelamento"
                value={
                  application.proposed_sale_amount_cents == null
                    ? "A definir com a loja"
                    : `${application.proposed_installment_count} × ${formatCents(application.proposed_installment_cents)}`
                }
                hint={
                  application.proposed_sale_amount_cents == null
                    ? undefined
                    : `${frequencyLabel(application.proposed_payment_frequency)} · 1ª em ${formatDay(application.proposed_first_due_on)}`
                }
              />
            </AdminMetrics>
          </AdminPanel>
          <div className="sd-bar">
            <nav className="sd-tabs" aria-label="Seções da solicitação">
              {tabs.map(([name, label]) => (
                <Link key={name} className="a2-button is-secondary" href={tabHref(name)} aria-current={tab === name ? "page" : undefined}>
                  {label}
                </Link>
              ))}
            </nav>
            <div className="sd-action-row sd-actions">
              {canCredit && (
                <div className="sd-manage">
                  <ApplicationManagementMenu
                    id={application.id}
                    status={application.status}
                    archived={Boolean(application.archived_at)}
                    discarded={Boolean(application.discarded_at)}
                    operator
                  />
                </div>
              )}
              {(application.status !== "draft" || storeLine) && (
                <details className="sd-options">
                  <summary className="a2-button is-secondary">
                    Mais ações <span aria-hidden="true">▾</span>
                  </summary>
                  <div className="sd-action-row">
                    {canCredit && inReview && (
                      <Link className="a2-button is-secondary" href={sequenceHref}>
                        Analisar em sequência
                      </Link>
                    )}
                    {canCredit && !singleMode && application.status === "in_review" && assignment?.user_id !== user.id && (
                      <form action={assignApplication}>
                        <input type="hidden" name="application_id" value={application.id} />
                        <input type="hidden" name="assignment_action" value="me" />
                        <button className="a2-button is-secondary" type="submit" name="user_id" value={user.id}>
                          Atribuir a mim
                        </button>
                      </form>
                    )}
                    {canCredit && application.status === "submitted" && (
                      <form action={setApplicationPriorityOnSheet}>
                        <input type="hidden" name="application_id" value={application.id} />
                        <button className="a2-button is-secondary" type="submit" name="priority" value={prioritized ? "0" : "1"}>
                          {prioritized ? "Tirar prioridade" : "Marcar prioridade"}
                        </button>
                      </form>
                    )}
                    {application.status !== "draft" && (
                      <Link className="a2-button is-secondary" href={`${tabHref("conversa")}#conversa`}>
                        <MessageSquare size={14} aria-hidden="true" />
                        Abrir conversa
                      </Link>
                    )}
                    {storeLine && (
                      <a className="a2-button is-secondary" href={storeLine.tel}>
                        <Phone size={14} aria-hidden="true" />
                        Ligar para a loja
                      </a>
                    )}
                  </div>
                </details>
              )}
            </div>
          </div>
          <NextStepCard
            steps={operatorWorkflow.steps}
            closed={operatorWorkflow.closed}
            emptyText={operatorWorkflow.closed ? "A solicitação foi encerrada. O histórico continua disponível para auditoria." : undefined}
          />
          {query.prioridade && (
            <div className="info-banner" role="status">
              Prioridade atualizada.
            </div>
          )}
          {erro === "prioridade" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível mudar a prioridade. Atualize a página e confira o status.
            </div>
          )}
          {restriction && (
            <div className="form-error mb-4" role="alert">
              <ShieldAlert size={14} className="mr-1 inline" />
              <strong>CPF na lista interna de restrição</strong> desde {formatDateTime(restriction.created_at)}: {restriction.reason}. É um
              aviso para a análise; a decisão continua sua.{" "}
              <Link className="table-link action-control" href="/operador/restricoes">
                Ver lista
              </Link>
            </div>
          )}
          {linkedLate.length > 0 && (
            <div className="form-error mb-4" role="alert">
              <ShieldAlert size={14} className="mr-1 inline" />
              <strong>CPF vinculado a outro CPF da mesma pessoa com valor vencido:</strong>{" "}
              {linkedLate.map((link) => `${formatCpf(link.other)} (${formatCents(link.overdue)} vencido)`).join(" · ")}. É um aviso; a
              decisão é sua.{" "}
              <Link className="table-link action-control" href={`${cpfHref(customer.cpf)}#mesma-pessoa`}>
                Ver vínculos
              </Link>
            </div>
          )}
          {similarity?.error && (
            <p className="sd-muted" role="status">
              Sinais de cadastros parecidos indisponíveis.
            </p>
          )}
          {similarityGroups.length > 0 && (
            <aside className="info-banner" aria-label="Cadastro parecido">
              <strong>Cadastro parecido</strong>
              <p>Confira os documentos dos cadastros indicados antes de decidir.</p>
              <ul className="flex flex-wrap gap-2">
                {similarityGroups.map((group) => (
                  <li key={group.group_id}>
                    <Link className="a2-button is-secondary" href={customerComparisonHref(group.group_id, application.id)}>
                      {SIMILARITY_LABELS[group.reason]}
                    </Link>
                  </li>
                ))}
              </ul>
            </aside>
          )}
          {query.decidida && (
            <div className="info-banner flex flex-wrap items-center justify-between gap-2" role="status">
              {waitingStore ? "Pedido enviado. A ficha fica aguardando a loja." : "Decisão registrada e enviada à loja."}
              {nextId && (
                <Link href={analysisHref} className="a2-button is-primary">
                  Analisar a próxima
                </Link>
              )}
            </div>
          )}
          {query.contato && (
            <div className="info-banner" role="status">
              Contato de cobrança registrado.
            </div>
          )}
          {query.perda && (
            <div className="info-banner" role="status">
              {query.perda === "desfeita"
                ? "Baixa como perda desfeita. A parcela voltou à carteira normal."
                : "Parcela baixada como perda. A dívida continua em aberto e pode ser cobrada; um pagamento depois conta como perda recuperada."}
            </div>
          )}
          {erro === "perda" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível baixar como perda. Informe o motivo e confira se a parcela está em aberto há 90 dias ou mais.
            </div>
          )}
          {erro === "desfazer-perda" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível desfazer a perda. Informe o motivo e confira se a parcela ainda está em aberto.
            </div>
          )}
          {query.promessa && (
            <div className="info-banner" role="status">
              {query.promessa === "kept" ? "Promessa marcada como cumprida." : "Promessa cancelada."}
            </div>
          )}
          {erro === "promessa" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível atualizar a promessa. No cancelamento, informe o motivo.
            </div>
          )}
          {erro === "retirar" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível retirar a proposta. Informe o motivo e confira se ela ainda aguarda o cliente.
            </div>
          )}
          {erro === "permissao" && (
            <div className="form-error mb-4" role="alert">
              Só o financeiro ou um administrador faz esta ação.
            </div>
          )}
          {query.tarefa && (
            <div className="info-banner" role="status">
              Lembrete salvo. Ele aparece em{" "}
              <Link className="table-link" href="/operador/tarefas">
                Tarefas
              </Link>{" "}
              no horário marcado.
            </div>
          )}
          {erro === "tarefa" && (
            <div className="form-error" role="alert">
              Não foi possível salvar o lembrete. Confira o título e a data e tente de novo.
            </div>
          )}
          {query.atribuida && (
            <div className="info-banner" role="status">
              Atribuição atualizada.
            </div>
          )}
          {query.checklist && (
            <div className="info-banner" role="status">
              Checklist salvo.
            </div>
          )}
          {query.nota && (
            <div className="info-banner" role="status">
              Nota interna adicionada.
            </div>
          )}
          {query.reaberta && (
            <div className="info-banner" role="status">
              Análise reaberta. Registre a nova decisão.
            </div>
          )}
          {query.documento && (
            <div className="info-banner" role="status">
              Marcação do documento salva. A loja vê o aviso na solicitação.
            </div>
          )}
          {["atribuir", "checklist", "nota", "reabrir", "documento"].includes(query.erro ?? "") && (
            <div className="form-error" role="alert">
              Não foi possível salvar. Confira os dados e tente de novo.
            </div>
          )}
          {query.erro === "entrada-uncertain" && (
            <div className="form-error mb-4" role="alert">
              O Asaas pode ter recebido o pedido, mas não confirmou o resultado. Confira a autorização no Asaas antes de tentar novamente ou
              liberar outra forma de pagamento.
            </div>
          )}
          {query.erro === "contato" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível registrar o contato. Em “Prometeu pagar” e “Pediu retorno”, informe uma data entre hoje e 60 dias.
            </div>
          )}
          {boleto && (
            <div className="info-banner">
              Boleto registrado em nome da CredCompras. O lembrete sai no vencimento quando os canais estiverem configurados.
            </div>
          )}
          {query.contrato && (
            <div className="info-banner" role="status">
              Contrato gerado com o modelo atual. O cliente aceita pelo link do cliente.
            </div>
          )}
          {query.erro === "contrato" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível gerar o contrato (cadastre o modelo em Configurações; contratos aceitos não mudam).
            </div>
          )}
          {query.acordo === "1" && (
            <div className="info-banner" role="status">
              Acordo criado. As parcelas escolhidas foram substituídas pelas do acordo; o carnê do acordo é emitido automaticamente.
              Registre o boleto manualmente só se alguma parcela ficar sem emissão.
            </div>
          )}
          {query.acordo === "cancelado" && (
            <div className="info-banner" role="status">
              Acordo cancelado. As parcelas originais voltaram a valer.
            </div>
          )}
          {query.erro === "acordo-cobranca" && (
            <div className="form-error mb-4" role="alert">
              O acordo aguarda a conferência das parcelas e o cancelamento das cobranças anteriores.
            </div>
          )}
          {query.erro === "acordo-baixa" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível dar baixa na parcela do acordo. Confira a data e o valor recebido: ele não pode passar da parcela com multa e
              juros da data.
            </div>
          )}
          {query.erro === "acordo-cancelar" && (
            <div className="form-error mb-4" role="alert">
              Informe um motivo de 3 a 300 caracteres e confirme o cancelamento.
            </div>
          )}
          {query.erro === "acordo-cancelamento-cobranca" && (
            <div className="form-error mb-4" role="alert">
              O acordo continua ativo. Confira se há parcela paga, cobrança pendente ou pagamento em processamento antes de tentar
              novamente.
            </div>
          )}
          {entrada && (
            <div className="info-banner" role="status">
              Pix da entrada gerado. A loja também vê o código na solicitação.
            </div>
          )}
          {cancelado && (
            <div className="info-banner">
              Cancelamento registrado na auditoria. Boletos e cobranças abertas no Asaas foram cancelados automaticamente.
            </div>
          )}
          {erro === "cancelamento" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível cancelar. Informe o motivo, confirme e verifique o status atual.
            </div>
          )}
          {erro === "cobranca" && (
            <div className="form-error mb-4" role="alert">
              A venda continua ativa. Uma cobrança do Asaas não foi cancelada e confirmada; confira o financeiro antes de tentar novamente.
            </div>
          )}
          {erro === "parcela-cobranca" && (
            <div className="form-error mb-4" role="alert">
              A parcela continua aberta. Confira se há cobrança aguardando confirmação, pagamento em conjunto, acordo ou débito do Pix
              Automático agendado ou inconclusivo.
            </div>
          )}
          {erro === "nao-cancelavel" && (
            <div className="form-error mb-4" role="alert">
              Esta venda não pode mais ser cancelada porque já foi entregue ou a antecipação foi enviada à loja.
            </div>
          )}
          <ReversalNotice baixa={baixa} erro={erro} />
          {baixa && baixa !== "desfeita" && (
            <div className="info-banner">
              Pagamento registrado manualmente. Os lembretes pendentes foram cancelados e o boleto aberto no Asaas é cancelado
              automaticamente.
            </div>
          )}
          {erro === "baixa" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível registrar o pagamento. Confira a data (até hoje), se ainda está em aberto e o valor: ele não pode passar da
              parcela com multa e juros da data.
            </div>
          )}
          {erro === "boleto" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível registrar o boleto. Confira o link HTTPS e se a parcela ainda não tem boleto.
            </div>
          )}
          {erro === "analise" && (
            <div className="form-error mb-4" role="alert">
              Não foi possível assumir a análise. Atualize a página e confira o status atual.
            </div>
          )}

          <AnalysisTab view={view} />

          <SaleTab view={view} />

          <AdvanceTab view={view} />

          <BillingTab view={view} />

          <ConversationTab view={view} />

          <HistoryTab view={view} />
        </div>
      </AdminScreen>
    </DetailNavigation>
  );
}
