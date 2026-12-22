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
  { key: "credito", label: "Crédito", events: ["application.submitted", "application.approved", "application.rejected", "application.needs_information", "application.transferred", "pre_application.received", "approval.expiring", "approval.expired", "preapproval.expiring", "document.flagged", "upload.received", "contract.accepted"] },
  { key: "financeiro", label: "Financeiro", events: ["payout.created", "payout.completed", "payout.failed", "payment.review", "fee.created", "fee.block_warning", "fee.tariff_scheduled", "fee.tariff_blocked", "agreement.created", "agreement.offer_requested", "agreement.proposal_accepted", "collection.promise_broken", "credit.low_balance", "entry.pix_expired"] },
  { key: "vendas", label: "Vendas", events: ["sale.completed", "sale.cancelled", "sale.cancellation_requested", "sale.cancellation_decided"] },
  { key: "atendimento", label: "Atendimento", events: ["application.message", "support.message", "customer.request", "customer.rating", "customer.unrecognized", "contract.identity_review"] },
  { key: "gestao", label: "Gestão e avisos", events: ["store.signup_submitted", "store.onboarding_idle", "store.payout_changed", "sensitive.action", "lgpd.request", "lgpd.due", "task.due", "material.new", "announcement.new", "import.completed"] },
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
  "password.reset_requested": "link de nova senha pedido pela matriz",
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
    case "agreement.created": return "A CredCompras fez um acordo de renegociação com um cliente desta loja.";
    case "fee.created": return `${details.kind === "setup" ? "Setup do sistema" : "Mensalidade"} de ${money(details.amount_cents)} gerado(a). Pague em Mensalidade.`;
    case "fee.tariff_scheduled": {
      const effectiveOn = typeof details.effective_on === "string" ? details.effective_on.split("-").reverse().join("/") : "";
      const percent = (value: number) => (value / 100).toFixed(2).replace(".", ",") + "%";
      const changes = [
        typeof details.commission_from === "number" && typeof details.commission_to === "number" && details.commission_from !== details.commission_to
          ? `Comissão de ${percent(details.commission_from)} para ${percent(details.commission_to)}.` : "",
        details.monthly_from !== details.monthly_to ? `Mensalidade de ${money(details.monthly_from)} para ${money(details.monthly_to)}.` : "",
        details.setup_from !== details.setup_to ? `Adesão de ${money(details.setup_from)} para ${money(details.setup_to)}.` : "",
        typeof details.block_days_from === "number" && typeof details.block_days_to === "number" && details.block_days_from !== details.block_days_to
          ? `Prazo para bloqueio por adesão em atraso de ${details.block_days_from} para ${details.block_days_to} dias.` : "",
      ].filter(Boolean);
      return [`Mudança de tarifas${typeof details.store === "string" ? ` em ${details.store}` : ""}${effectiveOn ? ` a partir de ${effectiveOn}` : ""}.`, ...changes].join(" ");
    }
    case "fee.tariff_blocked": return `A mudança de tarifas${typeof details.store === "string" ? ` em ${details.store}` : ""} foi suspensa. As condições vigentes continuam valendo.`;
    case "sale.cancelled": return "Uma venda foi cancelada pela CredCompras.";
    case "store.payout_changed": return area === "operator" ? `Conta de recebimento alterada na loja ${typeof details.store === "string" ? details.store : ""}. Confirme se foi combinada.` : "A conta de recebimento dos repasses foi alterada. Se não reconhece, fale com a CredCompras.";
    case "document.flagged": return `Documento com problema: ${typeof details.issue === "string" ? details.issue : "confira a solicitação"}. Envie de novo.`;
    case "sale.completed": return `Venda concluída pela loja: ${money(details.amount_cents)} em ${details.installments ?? ""}x. Registre os boletos de todas as parcelas para o cliente poder pagar a qualquer momento.`;
    case "contract.accepted": return "O cliente aceitou o contrato pelo link.";
    case "contract.identity_review": return "A identidade do contrato precisa de conferência manual. Abra Identidade antes do prazo.";
    case "collection.promise_broken": return `Promessa de pagamento não cumprida (prometida para ${typeof details.promised_on === "string" ? details.promised_on.split("-").reverse().join("/") : "data combinada"}). Retome o contato.`;
    case "pre_application.received": return `Nova ficha online recebida${typeof details.name === "string" ? ` de ${details.name}` : ""}. Abra em Fichas recebidas.`;
    case "application.message": return `Nova mensagem${typeof details.protocol === "string" ? ` na solicitação ${details.protocol}` : ""}: ${typeof details.preview === "string" ? details.preview : ""}`;
    case "sale.cancellation_requested": return `A loja pediu ${details.kind === "devolucao" ? "a devolução" : "o cancelamento"} de uma venda. Decida em Cancelamentos.`;
    case "sale.cancellation_decided": return `Seu pedido de ${details.kind === "devolucao" ? "devolução" : "cancelamento"} foi ${details.approved ? "aprovado: a venda foi cancelada" : "recusado pela CredCompras"}.`;
    case "agreement.proposal_accepted": return `${typeof details.name === "string" ? details.name : "O cliente"} aceitou a proposta de acordo. Confirme na venda para criar o acordo.`;
    case "application.transferred": return `Uma solicitação${typeof details.protocol === "string" ? ` (${details.protocol})` : ""} foi transferida para você.`;
    case "customer.rating": return `Nova avaliação de cliente: ${"★".repeat(Number(details.stars) || 0)}.`;
    case "preapproval.expiring": return "Pré-aprovado de cliente vence em até 7 dias.";
    case "approval.expiring": return `Aprovação${typeof details.protocol === "string" ? ` ${details.protocol}` : ""} vence ${details.valid_until ? `em ${String(details.valid_until).split("-").reverse().join("/")}` : "em breve"}. Conclua a venda antes disso.`;
    case "approval.expired": return `A aprovação${typeof details.protocol === "string" ? ` ${details.protocol}` : ""} expirou. Abra uma nova solicitação se o cliente quiser continuar.`;
    case "entry.pix_expired": return `O Pix da entrada${typeof details.protocol === "string" ? ` ${details.protocol}` : ""} venceu. Abra a venda para gerar um novo código.`;
    case "material.new": return `Novo material de divulgação: ${typeof details.title === "string" ? details.title : "banner ou promoção"}. Baixe em Materiais de divulgação.`;
    case "announcement.new": return `Comunicado da CredCompras: ${typeof details.title === "string" ? details.title : "novo aviso"}.`;
    case "task.due": return `Lembrete: ${typeof details.title === "string" ? details.title : "você tem uma tarefa agora"}.`;
    case "customer.request": return `Cliente pediu atendimento pelo app${typeof details.kind === "string" ? ` (${details.kind.replace("_", " ")})` : ""}. Responda em Atendimento ao cliente.`;
    case "lgpd.request": return `Novo pedido LGPD pelo app (${LGPD_KINDS[String(details.kind)] ?? "pedido"})${typeof details.name === "string" ? ` de ${details.name}` : ""}. Responda dentro do prazo em LGPD.`;
    case "lgpd.due": return `Pedido LGPD (${LGPD_KINDS[String(details.kind)] ?? "pedido"}) ${details.overdue ? "atrasado" : "vence em breve"}${typeof details.due_on === "string" ? `: prazo ${details.due_on.split("-").reverse().join("/")}` : ""}.`;
    case "sensitive.action": return `Ação sensível: ${SENSITIVE_ACTIONS[String(details.action)] ?? String(details.action ?? "alteração")}. Confira em Segurança.`;
    case "customer.unrecognized": return `Cliente não reconhece uma compra${typeof details.name === "string" ? ` (${details.name})` : ""} — verificar fraude em Atendimento ao cliente.`;
    case "store.signup_submitted": return `Nova loja enviou o cadastro ${details.origin === "site" ? "pelo site" : "pelo link"}${typeof details.name === "string" ? ` (${details.name})` : ""}. Confira e aprove em Cadastros de lojas.`;
    case "store.onboarding_idle": return `${typeof details.store === "string" ? details.store : "A unidade"} está há pelo menos 7 dias sem avanço no credenciamento e ainda não fez a primeira venda.`;
    case "credit.low_balance": return `Saldo de consultas baixo: ${money(details.balance_cents)}. Recarregue para continuar consultando.`;
    case "upload.received": return "Chegou uma foto de documento enviada pelo celular.";
    case "import.completed": return `A importação de ${details.kind === "products" ? "produtos" : "clientes"} foi ${details.status === "failed" ? "interrompida" : "concluída"}. Abra para conferir o resultado.`;
    case "support.message": return `${details.opened ? "Novo chamado" : "Nova mensagem no chamado"}: ${typeof details.subject === "string" ? details.subject : "suporte"}.`;
    default: return "Há uma atualização para você.";
  }
}

const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : null;

/** Known events have a destination even when an older notification has no link. */
export function notificationHref(item: Pick<NotificationItem, "event_type" | "href" | "application_id" | "details">, area: "operator" | "store") {
  const prefix = area === "operator" ? "/operador" : "/loja";
  const operator = area === "operator";
  const application = uuid(item.application_id);
  const details = item.details ?? {};
  const applicationHref = application ? `${prefix}/solicitacoes/${application}` : null;
  const inbox = `${prefix}/notificacoes`;
  let stored: URL | null = null;
  if (item.href?.startsWith(`${prefix}/`) && !/\\|%2f|%5c/i.test(item.href)) {
    try {
      const url = new URL(item.href, "https://panel.invalid");
      if (url.pathname.startsWith(`${prefix}/`) && url.pathname !== inbox) stored = url;
    } catch { /* Fall back to the event destination. */ }
  }
  const storedHref = stored ? `${stored.pathname}${stored.search}${stored.hash}` : null;
  const history = operator ? "/operador/repasses#historico" : "/loja/repasses#extrato";
  switch (item.event_type) {
    case "application.submitted":
    case "application.transferred": return storedHref ?? applicationHref ?? (operator ? "/operador/fila" : "/loja/solicitacoes");
    case "application.approved":
    case "approval.expiring": return applicationHref && !operator ? `${applicationHref}#concluir` : storedHref ?? applicationHref ?? `${prefix}/solicitacoes`;
    case "approval.expired": return applicationHref ?? storedHref ?? `${prefix}/solicitacoes`;
    case "entry.pix_expired": return applicationHref ? `${applicationHref}${operator ? "?aba=venda" : ""}#entrada` : storedHref ?? `${prefix}/solicitacoes`;
    case "application.rejected": return storedHref ?? applicationHref ?? `${prefix}/solicitacoes`;
    case "application.needs_information": return applicationHref ? `${applicationHref}${operator ? "?aba=analise" : ""}#pendencia` : storedHref ?? `${prefix}/solicitacoes`;
    case "application.message": return applicationHref ? `${applicationHref}${operator ? "?aba=conversa" : ""}#conversa` : storedHref ?? `${prefix}/solicitacoes`;
    case "document.flagged":
    case "upload.received": return applicationHref ? `${applicationHref}${operator ? "?aba=analise" : ""}#documentos` : storedHref ?? `${prefix}/solicitacoes`;
    case "pre_application.received": return storedHref ?? (operator ? "/operador/solicitacoes" : "/loja/fichas");
    case "preapproval.expiring": return storedHref ?? (operator ? "/operador/pre-aprovados?filtro=expiring" : "/loja/clientes");
    case "sale.completed":
    case "sale.cancelled":
    case "sale.cancellation_decided": return applicationHref ? `${applicationHref}${operator ? "?aba=venda#venda" : "/venda"}` : storedHref ?? (operator ? "/operador/vendas" : "/loja/pos-venda");
    case "sale.cancellation_requested": return storedHref ?? (operator ? "/operador/cancelamentos" : applicationHref ?? "/loja/pos-venda");
    case "contract.accepted": return applicationHref ? `${applicationHref}${operator ? "?aba=venda#venda" : "#contrato-status"}` : storedHref ?? `${prefix}/solicitacoes`;
    case "contract.identity_review": return operator ? "/operador/identidade" : storedHref ?? inbox;
    case "payout.created": return stored?.search ? storedHref! : history;
    case "payout.completed": return stored?.search ? storedHref! : `${prefix}/repasses?filtro=concluidos${operator ? "#historico" : "#extrato"}`;
    case "payout.failed": return stored?.search ? storedHref! : `${prefix}/repasses?filtro=falhas${operator ? "#historico" : "#extrato"}`;
    case "payment.review": return storedHref ?? (operator ? "/operador/auditoria?grupo=dinheiro" : "/loja/cobrancas");
    case "fee.created":
    case "fee.tariff_scheduled":
    case "fee.tariff_blocked":
    case "fee.block_warning": return storedHref ?? (operator ? "/operador/mensalidades" : "/loja/mensalidade");
    case "agreement.offer_requested":
    case "agreement.proposal_accepted":
    case "agreement.created": return operator && applicationHref ? `${applicationHref}?aba=venda#acordo` : storedHref ?? (operator ? "/operador/cobranca-hoje" : "/loja/cobrancas");
    case "collection.promise_broken": return operator && applicationHref ? `${applicationHref}?aba=cobranca#cobranca` : storedHref ?? (operator ? "/operador/cobranca-hoje" : "/loja/cobrancas");
    case "customer.request":
    case "customer.unrecognized": {
      const request = uuid(details.request_id);
      if (operator && request) return `/operador/atendimentos?pedido=${request}#detalhe`;
      if (operator && item.event_type === "customer.unrecognized" && !stored?.search) return "/operador/atendimentos?filtro=nao-reconhece";
      return storedHref ?? (operator ? "/operador/atendimentos" : "/loja/suporte");
    }
    case "customer.rating": return storedHref ?? `${prefix}/avaliacoes`;
    case "support.message": return storedHref ?? `${prefix}/suporte`;
    case "lgpd.request":
    case "lgpd.due": return storedHref ?? (operator ? "/operador/lgpd" : "/loja/conta");
    case "store.signup_submitted": {
      const request = uuid(details.request_id);
      return operator && request ? `/operador/lojas/cadastros/${request}` : storedHref ?? (operator ? "/operador/lojas/cadastros" : "/loja/conta");
    }
    case "store.onboarding_idle": return operator && stored?.pathname.startsWith("/operador/lojas/")
      ? `${stored.pathname}?aba=config#credenciamento` : operator ? "/operador/lojas" : inbox;
    case "store.payout_changed": return operator && stored?.pathname.startsWith("/operador/lojas/") && !stored.search
      ? `${stored.pathname}?aba=config#conta` : storedHref ?? (operator ? "/operador/lojas" : history);
    case "credit.low_balance": return operator ? storedHref ?? "/operador/consultas" : "/loja/consultas/recarga";
    case "sensitive.action": return storedHref ?? (operator ? "/operador/seguranca" : "/loja/conta");
    case "task.due": return storedHref ?? (operator ? "/operador/tarefas" : "/loja/suporte");
    case "material.new": return storedHref ?? `${prefix}/materiais`;
    case "announcement.new":
    case "board.post": return storedHref ?? `${prefix}/comunicados`;
    default: return storedHref ?? applicationHref ?? inbox;
  }
}
