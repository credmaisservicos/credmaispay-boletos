import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock3, FileText, LifeBuoy, ReceiptText, ShieldAlert } from "lucide-react";
import { registerInstallmentBoleto, startApplicationReview } from "@/app/actions/applications";
import { cancelApplication, cancelInstallment, cancelSale } from "@/app/actions/cancellations";
import { CancelForm } from "@/components/cancel-form";
import { DecisionForm } from "@/components/decision-form";
import { EntryChargeCard, type EntrySale } from "@/components/billing/entry-charge-card";
import { AgreementCard, type AgreementView } from "@/components/billing/agreement-card";
import { AgreementForm } from "@/components/billing/agreement-form";
import { readCollectionPolicy } from "@/lib/billing/late-charges";
import { operatorCan } from "@/lib/operator/permissions";
import { addDays } from "@/lib/ui/dates";
import { PortalLinkCard } from "@/components/billing/portal-link-card";
import { ContractCard, type SaleContract } from "@/components/billing/contract-card";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { CollectionContactForm, CollectionHistory, type CollectionContact } from "@/components/billing/collection-contact";
import { ApplicationStatus, StatusSteps } from "@/components/ui";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireOperator } from "@/lib/operator/context";
import { APPLICATION_STATUS_LABELS, AUDIT_EVENT_LABELS, DOCUMENT_LABELS, formatCents, formatCpf, formatDateTime, formatDay, installmentDisplay, todayInBrazil, waitLabel } from "@/lib/ui/labels";

const DECISION_LABELS: Record<string, string> = { approved: "Aprovada", rejected: "Recusada", needs_information: "Pedido de informações" };

export default async function OperatorApplicationDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string; boleto?: string; baixa?: string; cancelado?: string; entrada?: string; acordo?: string; contrato?: string; contato?: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, membership: operatorMembership } = await requireOperator();
  const [{ data: application }, query] = await Promise.all([
    client.from("applications").select("id, protocol, store_id, status, customer_waiting, customer_id, proposed_sale_amount_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description, submitted_at, created_at")
      .eq("id", id).maybeSingle(),
    searchParams,
  ]);
  const { erro, boleto, baixa, cancelado, entrada } = query;
  if (!application) notFound();
  const [{ data: customer }, { data: store }, { data: documents }, { data: decisions }, { data: audit }, { data: settings }, { data: sale }] = await Promise.all([
    client.from("customers").select("full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents")
      .eq("id", application.customer_id).maybeSingle(),
    client.from("stores").select("id, name, slug").eq("id", application.store_id).maybeSingle(),
    client.from("application_documents").select("id, document_type, file_name, file_size_bytes, statement_month, active, created_at")
      .eq("application_id", id).order("created_at", { ascending: false }),
    client.from("application_decisions").select("id, action, reason, approved_sale_amount_cents, approved_entry_cents, approved_installment_count, approved_installment_cents, approved_payment_frequency, approved_addon_rate_bps, approved_total_installments_cents, valid_until, created_at")
      .eq("application_id", id).order("created_at", { ascending: false }).limit(10),
    client.from("audit_events").select("id, event_type, created_at").eq("application_id", id).order("created_at", { ascending: false }).limit(20),
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps").eq("singleton", true).maybeSingle(),
    client.from("sales").select("id, status, installment_count, entry_cents, entry_status, entry_charge_id, entry_pix_copy_paste, entry_charge_expires_at, entry_paid_at").eq("application_id", id).maybeSingle(),
  ]);
  if (!customer) notFound();
  const decision = decisions?.[0];
  const { data: installments } = sale
    ? await client.from("installments").select("id, installment_number, due_on, amount_cents, status, boleto_url, agreement_id").eq("sale_id", sale.id).order("installment_number", { ascending: true })
    : { data: [] };
  const today = todayInBrazil();
  const { data: contractRow } = sale
    ? await client.from("sale_contracts").select("status, template_version, body, body_sha256, created_at, accepted_at, accepted_name, accepted_ip, accepted_user_agent").eq("sale_id", sale.id).maybeSingle()
    : { data: null };
  const canCredit = operatorCan(operatorMembership.operator_role ?? "admin", "credit");
  const canFinance = operatorCan(operatorMembership.operator_role ?? "admin", "finance");
  const { data: agreementRows } = sale
    ? await client.from("agreements").select("id, status, original_cents, late_charges_cents, discount_cents, total_cents, entry_cents, store_share_cents, note, created_at")
      .eq("sale_id", sale.id).neq("status", "cancelled").order("created_at", { ascending: false }).limit(1)
    : { data: [] };
  const agreementRow = agreementRows?.[0];
  const { data: agreementInstallments } = agreementRow
    ? await client.from("agreement_installments").select("id, number, is_entry, due_on, amount_cents, status, paid_at, paid_amount_cents, boleto_url, digitable_line").eq("agreement_id", agreementRow.id).order("number")
    : { data: [] };
  const agreement: AgreementView | null = agreementRow ? { ...agreementRow, installments: agreementInstallments ?? [] } as AgreementView : null;
  const { data: policyRow } = await client.from("platform_settings").select("late_fee_bps, late_interest_monthly_bps").eq("singleton", true).maybeSingle();
  const policy = readCollectionPolicy(policyRow);
  const openInstallments = (installments ?? []).filter((item) => item.status !== "paid" && item.status !== "cancelled")
    .map((item) => ({ id: item.id, number: item.installment_number, dueOn: item.due_on, amountCents: Number(item.amount_cents) }));
  const { data: portalLink } = sale
    ? await client.from("customer_portal_links").select("created_at, last_viewed_at, view_count").eq("sale_id", sale.id).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  // Internal CPF restriction (warning only; the decision stays with the analyst) and collection history.
  const [{ data: restriction }, { data: contactRows }] = await Promise.all([
    client.from("cpf_restrictions").select("reason, created_at").eq("cpf", customer.cpf).is("removed_at", null).maybeSingle(),
    sale ? client.from("collection_contacts").select("id, sale_id, installment_id, channel, outcome, promised_on, note, created_at").eq("sale_id", sale.id).order("created_at", { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
  ]);
  const contacts = (contactRows ?? []) as CollectionContact[];
  const activeDocuments = (documents ?? []).filter((document) => document.active);
  const replacedDocuments = (documents ?? []).filter((document) => !document.active);
  const statementCount = activeDocuments.filter((document) => document.document_type === "bank_statement").length;
  const receivedAt = application.submitted_at ?? application.created_at;
  const income = customer.monthly_income_cents as number | null;
  const defaultRate = application.proposed_payment_frequency === "weekly" ? settings?.default_weekly_rate_bps ?? 999
    : application.proposed_payment_frequency === "fortnightly" ? settings?.default_fortnightly_rate_bps ?? 899
      : settings?.default_addon_rate_bps ?? 1299;

  return <div className="page-content">
    <div className="page-heading">
      <div>
        <p className="eyebrow">{store?.name ?? "Loja"} · {application.protocol}</p>
        <h1>{customer.full_name}</h1>
        <p className="flex flex-wrap items-center gap-2">
          <ApplicationStatus status={application.status} />
          {application.customer_waiting && application.status === "submitted" && <span className="status-pill status-pending">Cliente aguardando na loja</span>}
          <span className="inline-flex items-center gap-1"><Clock3 size={12} /> Recebida {formatDateTime(receivedAt)} ({waitLabel(receivedAt)})</span>
        </p>
      </div>
      <Link href="/operador/fila" className="button-secondary"><ArrowLeft size={14} /> Voltar à fila</Link>
    </div>

    <StatusSteps status={application.status} />
    {restriction && <div className="form-error mb-4" role="alert"><ShieldAlert size={14} className="mr-1 inline" /><strong>CPF na lista interna de restrição</strong> desde {formatDateTime(restriction.created_at)}: {restriction.reason}. É um aviso para a análise; a decisão continua sua. <Link className="table-link" href="/operador/restricoes">Ver lista</Link></div>}
    {query.contato && <div className="info-banner" role="status">Contato de cobrança registrado.</div>}
    {query.erro === "contato" && <div className="form-error mb-4" role="alert">Não foi possível registrar o contato. Em “Prometeu pagar” e “Pediu retorno”, informe uma data entre hoje e 60 dias.</div>}
    {boleto && <div className="info-banner">Boleto registrado em nome da CredMaisPay. O lembrete sai no vencimento quando os canais estiverem configurados.</div>}
    {query.contrato && <div className="info-banner" role="status">Contrato gerado com o modelo atual. O cliente aceita pelo link do cliente.</div>}
    {query.erro === "contrato" && <div className="form-error mb-4" role="alert">Não foi possível gerar o contrato (cadastre o modelo em Política de crédito; contratos aceitos não mudam).</div>}
    {query.acordo === "1" && <div className="info-banner" role="status">Acordo criado. As parcelas escolhidas foram substituídas pelas do acordo; registre os boletos de cada parcela.</div>}
    {query.acordo === "cancelado" && <div className="info-banner" role="status">Acordo cancelado. As parcelas originais voltaram a valer.</div>}
    {query.erro === "acordo-baixa" && <div className="form-error mb-4" role="alert">Não foi possível dar baixa na parcela do acordo. Confira a data e o valor recebido.</div>}
    {query.erro === "acordo-cancelar" && <div className="form-error mb-4" role="alert">Não foi possível cancelar o acordo (informe o motivo; acordos com parcela paga não podem ser cancelados).</div>}
    {entrada && <div className="info-banner" role="status">Pix da entrada gerado. A loja também vê o código na solicitação.</div>}
    {cancelado && <div className="info-banner">Cancelamento registrado na auditoria. Se houver boleto emitido no banco, cancele-o também por lá.</div>}
    {erro === "cancelamento" && <div className="form-error mb-4">Não foi possível cancelar. Informe o motivo, confirme e verifique o status atual.</div>}
    {baixa && <div className="info-banner">Pagamento registrado manualmente. O repasse da loja foi gerado e os lembretes pendentes foram cancelados.</div>}
    {erro === "baixa" && <div className="form-error mb-4">Não foi possível registrar o pagamento. Confira a data (até hoje) e se ainda está em aberto.</div>}
    {erro === "boleto" && <div className="form-error mb-4">Não foi possível registrar o boleto. Confira o link HTTPS e se a parcela ainda não tem boleto.</div>}
    {erro === "analise" && <div className="form-error mb-4">Não foi possível assumir a análise. Atualize a página e confira o status atual.</div>}

    <div className="detail-main">
      <div>
        <section className="detail-card">
          <h2>Proposta da loja</h2><p>{application.sale_description || "Venda parcelada"}</p>
          <div className="detail-data-grid">
            <Data label="Valor da venda" value={formatCents(application.proposed_sale_amount_cents)} />
            <Data label="Entrada" value={formatCents(application.proposed_entry_cents)} />
            <Data label="Parcelamento proposto" value={`${application.proposed_installment_count} × ${formatCents(application.proposed_installment_cents)} · ${frequencyLabel(application.proposed_payment_frequency)}`} />
            <Data label="Primeiro vencimento" value={formatDay(application.proposed_first_due_on)} />
            <Data label="Renda mensal informada" value={income == null ? "—" : formatCents(income)} />
          </div>
        </section>

        <section className="detail-card">
          <h2>Ficha do cliente</h2><p>Dados enviados pela loja {store?.name ?? ""}. A decisão é sempre manual.</p>
          <div className="detail-data-grid">
            <Data label="CPF" value={formatCpf(customer.cpf)} /><Data label="Nascimento" value={customer.birth_date ? formatDay(customer.birth_date) : "—"} />
            <Data label="Telefone" value={customer.phone} /><Data label="E-mail" value={customer.email} />
            <Data label="Endereço" value={[customer.address_line, customer.address_number ?? "s/n", customer.address_complement].filter(Boolean).join(", ")} />
            <Data label="Bairro / cidade" value={[customer.neighborhood, customer.city, customer.state].filter(Boolean).join(" · ")} />
            <Data label="Profissão" value={customer.occupation ?? "—"} /><Data label="CEP" value={customer.postal_code ?? "—"} />
          </div>
        </section>

        {decision && <section className="detail-card">
          <h2>Última decisão</h2><p>{DECISION_LABELS[decision.action] ?? decision.action} em {formatDateTime(decision.created_at)}.</p>
          {decision.action === "approved" && <div className="detail-data-grid mb-4">
            <Data label="Valor aprovado" value={formatCents(decision.approved_sale_amount_cents)} />
            <Data label="Entrada aprovada" value={formatCents(decision.approved_entry_cents)} />
            <Data label="Frequência" value={frequencyLabel(decision.approved_payment_frequency ?? application.proposed_payment_frequency)} />
            <Data label="Acréscimo por parcela" value={`${(decision.approved_addon_rate_bps / 100).toFixed(2).replace(".", ",")}%`} />
            <Data label="Parcelamento" value={`${decision.approved_installment_count} × até ${formatCents(decision.approved_installment_cents)}`} />
            <Data label="Total das parcelas" value={formatCents(decision.approved_total_installments_cents)} />
            <Data label="Validade" value={formatDay(decision.valid_until)} />
          </div>}
          <div className="decision-reason">{decision.reason || (decision.action === "approved" ? "Proposta aprovada." : "Sem observação adicional.")}</div>
          {sale && <Link href={`/crediario/carnes/${sale.id}`} className="button-secondary mt-3"><ReceiptText size={14} /> Abrir carnê da venda</Link>}
        </section>}

        {sale && <section className="detail-card">
          <h2>Parcelas e boletos</h2><p>Os boletos são emitidos em nome da CredMaisPay. Registre aqui o link e a linha digitável de cada parcela emitida.</p>
          <div className="overflow-x-auto"><table className="installment-table min-w-[760px]"><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th>Boleto</th><th>Pagamento</th></tr></thead><tbody>
            {(installments ?? []).map((item) => {
              const display = installmentDisplay(item.status, item.due_on, today);
              const href = typeof item.boleto_url === "string" && item.boleto_url.startsWith("https://") ? item.boleto_url : null;
              return <tr key={item.id}>
                <td>{item.installment_number}/{sale.installment_count}</td>
                <td>{formatDay(item.due_on)}</td>
                <td className="font-bold">{formatCents(item.amount_cents)}</td>
                <td>{item.agreement_id ? <span className="status-pill status-review">Renegociada</span> : <span className={`status-pill ${display.tone}`}>{display.label}</span>}</td>
                <td>{href ? <a className="table-link" href={href} target="_blank" rel="noreferrer">Abrir boleto</a> : item.status === "scheduled" ? <details className="boleto-details"><summary className="cursor-pointer font-semibold text-brand">Registrar boleto</summary><form action={registerInstallmentBoleto} className="boleto-form"><input type="hidden" name="installment_id" value={item.id} /><input type="hidden" name="return_to" value={`/operador/solicitacoes/${application.id}`} /><label>Link HTTPS do boleto<input name="boleto_url" type="url" pattern="https://.*" placeholder="https://..." required /></label><label>Linha digitável (opcional)<input name="digitable_line" maxLength={120} inputMode="numeric" /></label><button className="button-primary !min-h-9" type="submit">Salvar boleto</button></form></details> : <span className="text-muted">—</span>}</td>
                <td>{item.status === "paid" ? <span className="text-muted">Pago</span> : item.status === "cancelled" ? <span className="text-muted">Cancelada</span> : <div className="grid gap-1"><ManualPaymentForm kind="installment" id={item.id} returnTo={`/operador/solicitacoes/${application.id}`} today={today} /><CancelForm action={cancelInstallment} hidden={{ installment_id: item.id, application_id: application.id }} summary="Cancelar parcela" warning="A parcela deixa de ser cobrada e seus lembretes são cancelados. Cancele também o boleto no banco, se emitido." button="Cancelar parcela" /></div>}</td>
              </tr>;
            })}
          </tbody></table></div>
          {sale.status === "active" && canFinance && !agreement && openInstallments.length > 0 && <div className="mt-4 border-t border-line pt-3"><AgreementForm saleId={sale.id} applicationId={application.id} installments={openInstallments} policy={policy} today={today} maxFirstDue={addDays(today, 90)} /></div>}
          {sale.status === "active" && <div className="mt-4 border-t border-line pt-3"><CancelForm action={cancelSale} hidden={{ sale_id: sale.id, application_id: application.id }} summary="Cancelar venda" warning="Cancela as parcelas em aberto, os lembretes e a entrada pendente. Parcelas já pagas e seus repasses são mantidos. Cancele também os boletos emitidos no banco." button="Cancelar venda" /></div>}
          {sale.status === "cancelled" && <p className="decision-reason mt-3">Venda cancelada.</p>}
        </section>}
        {sale && <section className="detail-card">
          <h2>Cobrança: histórico de contatos</h2><p>Ligações, mensagens e promessas de pagamento registradas pela equipe. A loja não vê este histórico.</p>
          {canFinance && <div className="mb-3"><CollectionContactForm saleId={sale.id} returnTo={`/operador/solicitacoes/${application.id}`} today={today} /></div>}
          <CollectionHistory contacts={contacts} />
        </section>}
        {sale && agreement && <AgreementCard agreement={agreement} area="operator" applicationId={application.id} today={today} policy={policy} />}
      </div>

      <aside className="side-stack">
        {["draft", "submitted", "in_review", "needs_information", "approved"].includes(application.status) && <section className="detail-card">
          <CancelForm action={cancelApplication} hidden={{ application_id: application.id }} summary="Cancelar solicitação" warning="Encerra a solicitação sem decisão de crédito (ex.: cliente desistiu). Fica registrado com o motivo." button="Cancelar solicitação" />
        </section>}
        {application.status === "submitted" && <section className="detail-card action-card">
          <h2>Começar análise</h2><p>Assuma este pedido para impedir que outro operador registre uma decisão ao mesmo tempo.</p>
          {canCredit ? <form action={startApplicationReview}><input type="hidden" name="application_id" value={application.id} /><button className="button-primary w-full" type="submit">Assumir análise</button></form> : <p className="status-explainer">A análise de crédito é feita por analistas ou administradores.</p>}
        </section>}
        {application.status === "in_review" && canCredit && <DecisionForm applicationId={application.id} proposedAmount={application.proposed_sale_amount_cents} proposedEntry={application.proposed_entry_cents} proposedInstallmentCount={application.proposed_installment_count} paymentFrequency={application.proposed_payment_frequency} defaultAddonRateBps={defaultRate} today={todayInBrazil()} />}
        {application.status !== "submitted" && application.status !== "in_review" && <section className="detail-card">
          <h2>Análise encerrada</h2>
          <p className="status-explainer">O status atual é “{APPLICATION_STATUS_LABELS[application.status] ?? application.status}”. {application.status === "needs_information" ? "A loja precisa complementar a proposta; ela volta à fila quando for reenviada." : "Não é possível registrar outra decisão neste estado."}</p>
        </section>}

        {sale && <EntryChargeCard sale={sale as EntrySale} applicationId={application.id} error={erro} manual={{ returnTo: `/operador/solicitacoes/${application.id}`, today }} />}
        {sale && sale.status !== "cancelled" && <PortalLinkCard saleId={sale.id} customerPhone={customer.phone} active={portalLink ? { createdAt: portalLink.created_at, lastViewedAt: portalLink.last_viewed_at, views: portalLink.view_count } : null} />}
        {sale && <ContractCard contract={contractRow as SaleContract | null} area="operator" saleId={sale.id} applicationId={application.id} canManage={canFinance} />}

        <section className="detail-card">
          <h2>Documentos</h2><p>{activeDocuments.length} arquivo{activeDocuments.length === 1 ? "" : "s"} ativo{activeDocuments.length === 1 ? "" : "s"} · {statementCount} de 3 extratos. Cada abertura é auditada.</p>
          <div className="documents-list-light">
            {activeDocuments.map((document) => <a key={document.id} className="document-link" href={`/api/documentos/${document.id}`} target="_blank" rel="noreferrer">
              <span className="document-link-main"><FileText size={15} /><span>{DOCUMENT_LABELS[document.document_type] ?? document.document_type}{document.document_type === "bank_statement" && document.statement_month ? ` · ${document.statement_month.slice(0, 7)}` : ""}</span></span>
              <small>Abrir</small>
            </a>)}
            {activeDocuments.length === 0 && <p className="text-xs text-muted">Nenhum documento ativo.</p>}
          </div>
          {replacedDocuments.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-[11px] font-semibold text-muted">{replacedDocuments.length} versão(ões) anterior(es)</summary>
            <div className="documents-list-light mt-2">{replacedDocuments.map((document) => <a key={document.id} className="document-link superseded-document" href={`/api/documentos/${document.id}`} target="_blank" rel="noreferrer">
              <span className="document-link-main"><FileText size={15} /><span>{DOCUMENT_LABELS[document.document_type] ?? document.document_type}</span></span><small>{formatDateTime(document.created_at)}</small>
            </a>)}</div>
          </details>}
        </section>

        <section className="detail-card">
          <h2>Histórico de atividade</h2><p>Eventos da solicitação para auditoria.</p>
          {(audit ?? []).length === 0 && <p className="text-xs text-muted">Nenhum evento registrado.</p>}
          <ol className="timeline">{(audit ?? []).map((event) => <li key={event.id}><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong><small>{formatDateTime(event.created_at)}</small></li>)}</ol>
          {(decisions ?? []).length > 1 && <details className="mt-3"><summary className="cursor-pointer text-[11px] font-semibold text-muted">Decisões anteriores</summary>
            <ol className="timeline mt-2">{decisions!.slice(1).map((item) => <li key={item.id}><strong>{DECISION_LABELS[item.action] ?? item.action}</strong>{item.reason && <span>{item.reason}</span>}<small>{formatDateTime(item.created_at)}</small></li>)}</ol>
          </details>}
        </section>
        <Link href={`/operador/suporte?solicitacao=${application.id}#novo`} className="button-secondary"><LifeBuoy size={14} /> Abrir chamado com a loja sobre esta solicitação</Link>
        {store && <Link href={`/operador/lojas/${store.id}`} className="panel-more !border-0">Ver cadastro da loja {store.name}</Link>}
      </aside>
    </div>
  </div>;
}

function Data({ label, value }: { label: string; value: string }) {
  return <div className="data-item"><small>{label}</small><strong>{value || "—"}</strong></div>;
}
