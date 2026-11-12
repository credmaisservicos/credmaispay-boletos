/** Text and link of an in-app notification (shared by the bell and the notifications page). */
export type NotificationItem = {
  id: string;
  event_type: string;
  application_id: string | null;
  href: string | null;
  details: Record<string, unknown> | null;
  read_at: string | null;
  created_at: string;
};

/** Explicit event groups shared by list queries and action return paths. */
export const NOTIFICATION_TYPES = [
  { key: "credito", label: "Crédito", events: ["application.submitted", "application.approved", "application.rejected", "application.needs_information", "application.transferred", "pre_application.received", "approval.expiring", "preapproval.expiring", "document.flagged", "upload.received", "contract.accepted"] },
  { key: "financeiro", label: "Financeiro", events: ["payout.created", "payout.completed", "payout.failed", "payment.review", "fee.created", "fee.block_warning", "agreement.created", "agreement.offer_requested", "agreement.proposal_accepted", "collection.promise_broken", "credit.low_balance"] },
  { key: "vendas", label: "Vendas", events: ["sale.completed", "sale.cancelled", "sale.cancellation_requested", "sale.cancellation_decided"] },
  { key: "atendimento", label: "Atendimento", events: ["application.message", "support.message", "customer.request", "customer.rating", "customer.unrecognized"] },
  { key: "gestao", label: "Gestão e avisos", events: ["store.signup_submitted", "store.payout_changed", "sensitive.action", "lgpd.request", "lgpd.due", "task.due", "material.new", "announcement.new"] },
] as const;

export function notificationTypeFilter(value: unknown) {
  return NOTIFICATION_TYPES.find((type) => type.key === value);
}

const money = (value: unknown) => typeof value === "number" || typeof value === "string"
  ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value) / 100)
  : "";

const LGPD_KINDS: Record<string, string> = { acesso: "acesso", correcao: "correção", exclusao: "exclusão", revogacao: "revogação de consentimento" };
const SENSITIVE_ACTIONS: Record<string, string> = {
  "installment.paid_manual": "baixa manual de parcela", "installment.cancelled": "parcela cancelada", "installment.written_off": "baixa como perda",
  "store.fees_changed": "condições da loja alteradas", "settings.changed": "configurações alteradas", "sessions.ended": "sessões encerradas",
  "lgpd.anonymized": "dados de cliente anonimizados",
};

export function notificationText(item: Pick<NotificationItem, "event_type" | "details">, area: "operator" | "store") {
  const details = item.details ?? {};
  switch (item.event_type) {
    case "application.submitted": return area === "operator" ? "Nova solicitação recebida. Abra para analisar os dados e documentos." : "Solicitação enviada para análise.";
    case "application.approved": return "A solicitação foi aprovada. Confira os termos para concluir a venda.";
    case "application.rejected": return "A solicitação foi recusada. Abra para ver o motivo.";
    case "application.needs_information": return "O operador pediu informações adicionais para esta solicitação.";
    case "payout.created": return `Novo repasse de ${money(details.amount_cents)}: o cliente pagou ${details.source === "entry" ? "a entrada" : details.source === "agreement" ? "uma parcela do acordo" : "uma parcela"}.`;
    case "payout.completed": return `Repasse enviado: ${money(details.amount_cents)} para a conta da loja${Number(details.count) > 1 ? ` (${details.count} pagamentos de clientes)` : ""}.`;
    case "fee.block_warning": return `Setup de ${money(details.amount_cents)} em aberto: a loja será bloqueada ${Number(details.days) === 1 ? "amanhã" : `em ${details.days ?? 5} dias`}${typeof details.block_on === "string" ? ` (${details.block_on.split("-").reverse().join("/")})` : ""}. Pague o Pix em Mensalidade.`;
    case "agreement.offer_requested": return `${typeof details.name === "string" ? details.name : "Um cliente"} pediu pelo app um acordo pronto (${details.count ?? ""}x, ${money(details.total_cents)}). Confirme em Cobrança do dia.`;
    case "payout.failed": return `Repasse de ${money(details.amount_cents)} com falha. Revise e reenvie.`;
    case "payment.review": return "Pagamento recebido com valor diferente do esperado. Confira na auditoria.";
    case "agreement.created": return "A CredMaisPay fez um acordo de renegociação com um cliente desta loja.";
    case "fee.created": return `${details.kind === "setup" ? "Setup do sistema" : "Mensalidade"} de ${money(details.amount_cents)} gerado(a). Pague em Mensalidade.`;
    case "sale.cancelled": return "Uma venda foi cancelada pela CredMaisPay.";
    case "store.payout_changed": return area === "operator" ? `Conta de recebimento alterada na loja ${typeof details.store === "string" ? details.store : ""}. Confirme se foi combinada.` : "A conta de recebimento dos repasses foi alterada. Se não reconhece, fale com a CredMaisPay.";
    case "document.flagged": return `Documento com problema: ${typeof details.issue === "string" ? details.issue : "confira a solicitação"}. Envie de novo.`;
    case "sale.completed": return `Venda concluída pela loja: ${money(details.amount_cents)} em ${details.installments ?? ""}x. Registre os boletos de todas as parcelas para o cliente poder pagar a qualquer momento.`;
    case "contract.accepted": return "O cliente aceitou o contrato pelo link.";
    case "collection.promise_broken": return `Promessa de pagamento não cumprida (prometida para ${typeof details.promised_on === "string" ? details.promised_on.split("-").reverse().join("/") : "data combinada"}). Retome o contato.`;
    case "pre_application.received": return `Nova ficha online recebida${typeof details.name === "string" ? ` de ${details.name}` : ""}. Abra em Fichas recebidas.`;
    case "application.message": return `Nova mensagem${typeof details.protocol === "string" ? ` na solicitação ${details.protocol}` : ""}: ${typeof details.preview === "string" ? details.preview : ""}`;
    case "sale.cancellation_requested": return `A loja pediu ${details.kind === "devolucao" ? "a devolução" : "o cancelamento"} de uma venda. Decida em Cancelamentos.`;
    case "sale.cancellation_decided": return `Seu pedido de ${details.kind === "devolucao" ? "devolução" : "cancelamento"} foi ${details.approved ? "aprovado: a venda foi cancelada" : "recusado pela CredMaisPay"}.`;
    case "agreement.proposal_accepted": return `${typeof details.name === "string" ? details.name : "O cliente"} aceitou a proposta de acordo. Confirme na venda para criar o acordo.`;
    case "application.transferred": return `Uma solicitação${typeof details.protocol === "string" ? ` (${details.protocol})` : ""} foi transferida para você.`;
    case "customer.rating": return `Nova avaliação de cliente: ${"★".repeat(Number(details.stars) || 0)}.`;
    case "preapproval.expiring": return "Pré-aprovado de cliente vence em até 7 dias.";
    case "approval.expiring": return `Aprovação${typeof details.protocol === "string" ? ` ${details.protocol}` : ""} vence ${details.valid_until ? `em ${String(details.valid_until).split("-").reverse().join("/")}` : "em breve"}. Conclua a venda antes disso.`;
    case "material.new": return `Novo material de divulgação: ${typeof details.title === "string" ? details.title : "banner ou promoção"}. Baixe em Materiais de divulgação.`;
    case "announcement.new": return `Comunicado da CredMaisPay: ${typeof details.title === "string" ? details.title : "novo aviso"}.`;
    case "task.due": return `Lembrete: ${typeof details.title === "string" ? details.title : "você tem uma tarefa agora"}.`;
    case "customer.request": return `Cliente pediu atendimento pelo app${typeof details.kind === "string" ? ` (${details.kind.replace("_", " ")})` : ""}. Responda em Atendimento ao cliente.`;
    case "lgpd.request": return `Novo pedido LGPD pelo app (${LGPD_KINDS[String(details.kind)] ?? "pedido"})${typeof details.name === "string" ? ` de ${details.name}` : ""}. Responda dentro do prazo em LGPD.`;
    case "lgpd.due": return `Pedido LGPD (${LGPD_KINDS[String(details.kind)] ?? "pedido"}) ${details.overdue ? "atrasado" : "vence em breve"}${typeof details.due_on === "string" ? `: prazo ${details.due_on.split("-").reverse().join("/")}` : ""}.`;
    case "sensitive.action": return `Ação sensível: ${SENSITIVE_ACTIONS[String(details.action)] ?? String(details.action ?? "alteração")}. Confira em Segurança.`;
    case "customer.unrecognized": return `Cliente não reconhece uma compra${typeof details.name === "string" ? ` (${details.name})` : ""} — verificar fraude em Atendimento ao cliente.`;
    case "store.signup_submitted": return `Nova loja enviou o cadastro ${details.origin === "site" ? "pelo site" : "pelo link"}${typeof details.name === "string" ? ` (${details.name})` : ""}. Confira e aprove em Cadastros de lojas.`;
    case "credit.low_balance": return `Saldo de consultas baixo: ${money(details.balance_cents)}. Recarregue para continuar consultando.`;
    case "upload.received": return "Chegou uma foto de documento enviada pelo celular.";
    case "support.message": return `${details.opened ? "Novo chamado" : "Nova mensagem no chamado"}: ${typeof details.subject === "string" ? details.subject : "suporte"}.`;
    default: return "Há uma atualização para você.";
  }
}

/** Only relative paths of the user's own panel are followed. */
export function notificationHref(item: Pick<NotificationItem, "href" | "application_id">, area: "operator" | "store") {
  const prefix = area === "operator" ? "/operador" : "/loja";
  if (item.href && item.href.startsWith(`${prefix}/`) && !item.href.startsWith("//")) return item.href;
  return item.application_id ? `${prefix}/solicitacoes/${item.application_id}` : `${prefix}/notificacoes`;
}
