export const APPLICATION_STATUS_LABELS: Record<string, string> = {
  draft: "Rascunho",
  submitted: "Aguardando análise",
  in_review: "Em análise",
  needs_information: "Precisa de informação",
  approved: "Aprovada",
  expired: "Aprovação expirada",
  rejected: "Recusada",
  sale_completed: "Venda concluída",
  cancelled: "Cancelada",
};

/** Store panel wording: "sua vez" means the store's turn, so it never reaches the operator panel. */
export const STORE_APPLICATION_STATUS_LABELS: Record<string, string> = {
  ...APPLICATION_STATUS_LABELS,
  needs_information: "Falta informação (sua vez)",
};

const APPLICATION_STATUS_CLASSES: Record<string, string> = {
  draft: "status-review",
  submitted: "status-pending",
  in_review: "status-review",
  needs_information: "status-info",
  approved: "status-approved",
  expired: "status-declined",
  sale_completed: "status-approved",
  rejected: "status-declined",
  cancelled: "status-declined",
};

export function applicationStatusClass(status: string) {
  return APPLICATION_STATUS_CLASSES[status] ?? "status-review";
}

export const DOCUMENT_LABELS: Record<string, string> = {
  identity: "RG ou CNH",
  address: "Comprovante de endereço",
  bank_statement: "Extrato bancário",
  payslip: "Holerite",
  other_income: "Comprovante de renda",
};

export const NOTIFICATION_LABELS: Record<string, string> = {
  scheduled: "Agendado",
  sending: "Enviando",
  sent: "Enviado",
  failed: "Falha",
  cancelled: "Cancelado",
};

export const AUDIT_EVENT_LABELS: Record<string, string> = {
  "lgpd.self_export": "Cliente baixou os próprios dados (LGPD)",
  "application.transferred": "Solicitação transferida de responsável",
  "sale.cancellation_decided": "Pedido de cancelamento decidido",
  "fee.created": "Cobrança do sistema gerada",
  "payout.created": "Pagamento à loja gerado",
  "payout.advance_created": "Antecipação gerada",
  "payout.advance_approved": "Antecipação aprovada",
  "payout.advance_requires_new_approval": "Antecipação voltou para aprovação",
  "finance.dual_approval_limit_changed": "Limite de segunda aprovação alterado",
  "finance.dual_approval_requested": "Primeira aprovação financeira registrada",
  "finance.dual_approval_confirmed": "Segunda aprovação financeira registrada",
  "finance.dual_approval_invalidated": "Aprovação financeira invalidada",
  "payout.failed": "Antecipação com falha no envio",
  "store.payout_changed": "Conta de recebimento alterada",
  "sessions.ended": "Sessões encerradas",
  "lgpd.anonymized": "Dados anonimizados (LGPD)",
  "agreement.proposal_accepted": "Proposta de acordo aceita",
  "customer.rating": "Cliente avaliou a loja",
  "agreement.proposal_withdrawn": "Proposta de acordo retirada",
  "announcement.cancelled": "Comunicado cancelado",
  "announcement.updated": "Comunicado editado",
  "collection.promise_closed": "Promessa de pagamento encerrada",
  "customer_announcement.updated": "Aviso do app do cliente editado",
  "fee.reopened": "Mensalidade reaberta",
  "installment.write_off_reversed": "Perda desfeita",
  "sale.cancellation_withdrawn": "Loja desistiu do pedido de cancelamento",
  "store.whatsapp_changed": "WhatsApp da loja alterado",
  "application.submitted": "Solicitação enviada para análise",
  "application.review_started": "Operador iniciou a análise",
  "application.approved": "Solicitação aprovada",
  "application.expired": "Aprovação expirada",
  "data.exported": "Exportação de dados",
  "application.rejected": "Solicitação recusada",
  "application.needs_information": "Operador pediu informações",
  "sale.completed": "Venda concluída e parcelas criadas",
  "boleto.registered": "Boleto registrado em uma parcela",
  "document.accessed": "Documento consultado",
  "notification.retry_requested": "Reenvio de lembrete solicitado",
  "store.created": "Loja cadastrada",
  "store.signup_cnpj_document_view": "Cartão CNPJ do cadastro consultado",
  "store.signup_cnpj_document_deleted": "Cartão CNPJ do cadastro excluído",
  "store.member_assigned": "Acesso atribuído",
  "store.network_admin_changed": "Administração da rede alterada",
  "store.network_staff_saved": "Permissões da equipe da rede atualizadas",
  "store.network_staff_removed": "Acesso da equipe da rede removido",
  "store.network_staff_invite_requested": "Convite da equipe da rede solicitado",
  "store.network_staff_invite_accepted": "Convite da equipe da rede aceito",
  "store.member_status_changed": "Acesso de usuário alterado",
  "store.status_changed": "Status da loja alterado",
  "store.billing_profile_updated": "Dados do carnê atualizados",
  "store.payout_destination_updated": "Conta de recebimento alterada",
  "store.pix_change_requested": "Troca de chave Pix solicitada",
  "store.pix_change_contested": "Troca de chave Pix contestada",
  "store.pix_change_notice_result": "Resultado do aviso de troca da chave Pix",
  "store.pix_change_activated": "Nova chave Pix de recebimento ativada",
  "store.credit_portfolio_changed": "Teto da carteira da loja alterado",
  "entry.charge_created": "Pix da entrada gerado",
  "entry.paid": "Entrada paga à CredMaisPay",
  "installment.paid": "Parcela paga à CredMaisPay",
  "payment.amount_mismatch": "Pagamento com valor diferente (revisão)",
  "payment.needs_review": "Pagamento em revisão pela CredMaisPay",
  "reconciliation.reviewed": "Exceção de conciliação conferida",
  "payout.retry_requested": "Reenvio de antecipação solicitado",
  "application.cancelled": "Solicitação cancelada",
  "sale.cancelled": "Venda cancelada",
  "sale.links_sent": "Contrato e Pix enviados ao cliente",
  "document.ai_review": "Documento lido pela IA",
  "installment.cancelled": "Parcela cancelada",
  "installment.paid_manual": "Baixa manual de parcela",
  "installment.written_off": "Parcela baixada como perda",
  "store.fees_changed": "Comissão ou mensalidade da loja alterada",
  "entry.paid_manual": "Entrada registrada manualmente",
  "installment.payment_reversed": "Baixa manual de parcela desfeita",
  "entry.payment_reversed": "Baixa manual de entrada desfeita",
  "fee.charge_created": "Pix da mensalidade gerado",
  "fee.boleto_registered": "Boleto da mensalidade registrado",
  "fee.paid": "Mensalidade paga (banco)",
  "fee.paid_manual": "Mensalidade paga (baixa manual)",
  "fee.cancelled": "Mensalidade cancelada",
  "portal.link_created": "Link do cliente gerado",
  "portal.link_revoked": "Link do cliente revogado",
  "agreement.created": "Acordo de renegociação criado",
  "agreement.installment_paid": "Parcela de acordo paga",
  "agreement.cancelled": "Acordo cancelado",
  "operator.assigned": "Operador adicionado",
  "operator.access_changed": "Acesso de operador alterado",
  "security.access_reviewed": "Revisão de acessos registrada",
  "contract.accepted": "Contrato aceito pelo cliente",
  "customer.request": "Pedido do cliente pelo app",
  "cpf.lookup": "Consulta rápida de CPF",
  "lgpd.export": "Exportação de dados (LGPD)",
  "store.staff_visibility": "Permissão dos funcionários alterada",
  "sale.cancellation_requested": "Cancelamento pedido pela loja",
  "customer.request_answered": "Pedido do cliente respondido",
  "contract.template_saved": "Modelo de contrato salvo",
  "restriction.added": "CPF incluído na lista de restrição",
  "restriction.removed": "CPF retirado da lista de restrição",
  "collection.contact": "Contato de cobrança registrado",
  "message.template_saved": "Modelo de mensagem alterado",
  "platform.notice_changed": "Aviso nos painéis alterado",
  "platform.hours_changed": "Horário de atendimento ou regra de 2FA alterados",
  "store.unblocked": "Loja desbloqueada temporariamente",
  "store.unblock_ended": "Desbloqueio temporário encerrado",
  "application.assigned": "Solicitação atribuída a operador",
  "application.reopened": "Análise reaberta após recusa",
  "credit_limit.changed": "Limite de crédito do CPF alterado",
  "preapproval.granted": "Crédito pré-aprovado concedido",
  "preapproval.revoked": "Crédito pré-aprovado revogado",
  "cpf.preapproval_lookup": "Consulta de pré-aprovação do CPF",
  "document.flagged": "Documento marcado com problema",
  "user.mfa_reset": "Verificação em duas etapas redefinida",
  "store.registration_updated": "Cadastro da loja atualizado",
  "customer.verified": "Cliente confirmou o código de verificação",
  "agreement.installment_pix_created": "Pix da parcela do acordo gerado",
  "agreement.offer_requested": "Oferta de acordo solicitada",
  "agreement.payment_reversed": "Pagamento do acordo estornado",
  "bank_charge.remembered": "Cobrança bancária registrada para conferência",
  "boleto.corrected": "Boleto corrigido",
  "bundle.paid": "Pacote de parcelas pago",
  "bundle.pix_created": "Pix do pacote de parcelas gerado",
  "bureau.balance_adjusted": "Saldo de consultas de bureau ajustado",
  "bureau.consulted": "Consulta de bureau realizada",
  "bureau.topup_paid": "Recarga de consultas de bureau paga",
  "case.aftersale_updated": "Caso de pós-venda atualizado",
  "case.renegotiation_decided": "Renegociação decidida",
  "collection.promise_broken": "Promessa de pagamento quebrada",
  "collection.promise_changed": "Promessa de pagamento alterada",
  "collection.promise_kept": "Promessa de pagamento cumprida",
  "collection.promise_reopened": "Promessa de pagamento reaberta",
  "customer.contact_change_cancelled": "Troca de contato do cliente cancelada",
  "customer.contact_change_started": "Troca de contato do cliente iniciada",
  "customer.contact_recovery_authorized": "Recuperação de contato do cliente autorizada",
  "customer.contact_verified": "Contato do cliente confirmado",
  "customer.created": "Cliente cadastrado",
  "customer.reference_updated": "Referência do cliente atualizada",
  "customer.registration_updated": "Cadastro do cliente atualizado",
  "customer_attachment.accessed": "Anexo do cliente consultado",
  "customer_attachment.customer_accessed": "Anexo consultado pelo cliente",
  "customer_attachment.registered": "Anexo do cliente registrado",
  "delivery.contract_requested": "Contrato de entrega solicitado",
  "delivery.resolved": "Entrega resolvida",
  "documents.retention_purged": "Documentos apagados pela política de retenção",
  "entry.charge_replaced": "Cobrança da entrada substituída",
  "fee.charge_requested": "Cobrança de tarifa solicitada",
  "fee.corrected": "Tarifa corrigida",
  "field.commission_mark_reversed": "Comissão de campo: pagamento desfeito",
  "field.commission_marked_paid": "Comissão de campo marcada como paga",
  "field.seller_reassigned": "Vendedor de campo reatribuído",
  "installment.pix_created": "Pix da parcela gerado",
  "notification.cancelled": "Notificação cancelada",
  "notification.rescheduled": "Notificação reagendada",
  "operator.expense_saved": "Custo registrado pelo operador",
  "operator.prospect_saved": "Prospecto salvo pelo operador",
  "operator.task_completion": "Tarefa do operador concluída",
  "operator.task_protocol_linked": "Tarefa vinculada a um protocolo",
  "operator.task_scheduled": "Tarefa do operador agendada",
  "payoff.paid": "Quitação antecipada paga",
  "payoff.pix_created": "Pix de quitação antecipada gerado",
  "payout.completed": "Repasse concluído",
  "quotation.converted": "Cotação convertida em venda",
  "reconciliation.external_recorded": "Pagamento externo registrado na conciliação",
  "reconciliation.link_requested": "Vínculo de pagamento solicitado na conciliação",
  "reconciliation.payment_linked": "Pagamento vinculado na conciliação",
  "reconciliation.payment_reprocessed": "Pagamento reprocessado na conciliação",
  "reconciliation.reopened": "Conciliação reaberta",
  "referral.cancelled": "Indicação cancelada",
  "referral.rewarded": "Indicação premiada",
  "retention.batch_approved": "Lote de retenção aprovado",
  "retention.policy_changed": "Política de retenção alterada",
  "retention.skipped": "Retenção ignorada",
  "retention.storage_removed": "Arquivo removido pela retenção",
  "settings.changed": "Configuração alterada",
  "stock.adjusted": "Estoque ajustado",
  "stock.reversed": "Movimento de estoque estornado",
  "store.signup_cnpj_orphan_deleted": "Cartão CNPJ órfão do cadastro excluído",
  "store.signup_invite_revoked": "Convite de cadastro de loja revogado",
  "store.signup_invited": "Convite de cadastro de loja enviado",
  "store.signup_access_requested": "Reenvio do acesso da loja solicitado",
  "store.onboarding_idle": "Credenciamento sem avanço",
  "store.signup_rejected": "Cadastro de loja recusado",
  "store.signup_returned": "Cadastro de loja devolvido para ajustes",
  "store.signup_submitted": "Cadastro de loja enviado",
  "store.signup_upload_reservation_expired": "Reserva de envio do cadastro de loja expirou",
};

export const FEE_STATUS: Record<string, { label: string; tone: string }> = {
  open: { label: "Em aberto", tone: "status-pending" },
  paid: { label: "Paga", tone: "status-approved" },
  cancelled: { label: "Cancelada", tone: "status-review" },
};

/** Title of a store fee: the setup charge, or the monthly fee identified by its period start date. */
export const feeTitle = (kind: string, periodStart: string) => kind === "setup" ? "Taxa de adesão" : `Mensalidade de ${formatDay(periodStart)}`;

/** "outubro de 2026" for a YYYY-MM-01 reference month. */
export const formatMonth = (day: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date(`${day.slice(0, 10)}T12:00:00-03:00`));

export const formatStatementMonths = (document: { statement_month: string | null; additional_statement_months?: string[] }) =>
  document.statement_month ? [document.statement_month, ...(document.additional_statement_months ?? [])].map(formatMonth).join(", ") : "";

export const PAYOUT_STATUS: Record<string, { label: string; tone: string }> = {
  awaiting_approval: { label: "Aguardando aprovação", tone: "status-pending" },
  pending: { label: "Aguardando envio", tone: "status-pending" },
  processing: { label: "Em processamento", tone: "status-review" },
  completed: { label: "Enviado", tone: "status-approved" },
  failed: { label: "Falhou", tone: "status-declined" },
  cancelled: { label: "Cancelado", tone: "status-review" },
};

/** Store panel wording ("sua conta" is the store's account). */
export const STORE_PAYOUT_STATUS: Record<string, { label: string; tone: string }> = {
  ...PAYOUT_STATUS,
  awaiting_approval: { label: "Em aprovação pela CredMaisPay", tone: "status-pending" },
  processing: { label: "Enviando para sua conta", tone: "status-review" },
};

/** Short relative age such as "há 25 min", for queue waiting time. */
export function waitLabel(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  const days = Math.floor(hours / 24);
  return `há ${days} dia${days === 1 ? "" : "s"}`;
}

const INSTALLMENT_LABELS: Record<string, string> = {
  scheduled: "Aguardando emissão do boleto",
  issued: "Boleto emitido",
  sent: "Boleto enviado ao cliente",
  paid: "Paga",
  overdue: "Vencida",
  failed: "Falha no envio",
  cancelled: "Cancelada",
};

/** Displayed installment status: unpaid installments past due show as overdue. */
export function installmentDisplay(status: string, dueOn: string, today: string) {
  const overdue = status !== "paid" && status !== "cancelled" && dueOn < today;
  const label = overdue ? "Vencida" : INSTALLMENT_LABELS[status] ?? status;
  const tone = status === "paid" ? "status-approved" : overdue || status === "failed" ? "status-declined" : status === "cancelled" ? "status-review" : status === "scheduled" ? "status-pending" : "status-info";
  return { label, tone, overdue };
}

export const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeZone: "America/Sao_Paulo" });
const shortDateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "America/Sao_Paulo" });
const dateTimeFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export const formatCents = (cents: number) => brl.format(cents / 100);
/** Formats a `YYYY-MM-DD` calendar date without shifting it across time zones. */
export const formatDay = (day: string) => dateFormat.format(new Date(`${day}T12:00:00-03:00`));
export const formatShortDay = (day: string) => shortDateFormat.format(new Date(`${day}T12:00:00-03:00`));
export const formatDateTime = (value: string) => dateTimeFormat.format(new Date(value));
export const formatCpf = (cpf: string) => cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");

/** True when an ISO instant is still in the future (request-time check on the server). */
export function isFutureInstant(iso: string | null | undefined, now = Date.now()) {
  return Boolean(iso) && new Date(iso!).getTime() > now;
}

/** Current calendar date in Brazil as `YYYY-MM-DD`. */
export function todayInBrazil(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** Where a store payout came from; one advance per sale in the current model. */
export function payoutSourceLabel(source: string, installmentNumber?: number | null) {
  if (source === "advance") return "Antecipação da venda";
  if (source === "entry") return "Entrada";
  if (source === "agreement") return "Parcela de acordo";
  return `Parcela ${installmentNumber ?? ""}`.trim();
}
