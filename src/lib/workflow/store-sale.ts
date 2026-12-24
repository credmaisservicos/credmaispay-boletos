import { advanceProgress } from "../store/advance-progress.mjs";

export type StoreSaleStep = {
  title: string;
  owner: "Loja" | "Cliente e loja" | "CredCompras" | null;
  description: string;
  deadline?: string;
  action?: { label: string; href: string };
};

/** The store's next step before a sale exists, including requests with no further action. */
export function storeApplicationStep({ status, detailHref, resumeHref, approvalUntil, discarded = false }: {
  status: string;
  detailHref: string;
  resumeHref?: string;
  approvalUntil?: string;
  discarded?: boolean;
}): StoreSaleStep {
  if (discarded) return { title: "Rascunho descartado", owner: null, description: "Restaure o rascunho pelo menu Ações se precisar continuar." };
  switch (status) {
    case "draft": return {
      title: "Enviar solicitação", owner: "Loja",
      description: resumeHref ? "Preencha os dados que faltam e envie para análise." : "Uma pessoa com permissão para criar solicitações precisa continuar o rascunho.",
      action: resumeHref ? { label: "Continuar preenchimento", href: resumeHref } : undefined,
    };
    case "submitted": return { title: "Aguardando análise", owner: "CredCompras", description: "A equipe de crédito vai analisar a solicitação. A decisão aparece aqui." };
    case "in_review": return { title: "Solicitação em análise", owner: "CredCompras", description: "A equipe confere os dados e os documentos antes de registrar a decisão." };
    case "needs_information": return {
      title: "Responder ao pedido da análise", owner: "Loja",
      description: resumeHref ? "Confira o pedido e envie as informações que faltam." : "Uma pessoa com permissão para complementar solicitações precisa responder ao pedido.",
      action: { label: "Ver pedido da análise", href: `${detailHref}#pendencia` },
    };
    case "approved": return approvalUntil
      ? { title: "Aprovação expirada", owner: "Loja", description: "Abra uma nova solicitação se o cliente quiser continuar com a compra." }
      : { title: "Validade da aprovação indisponível", owner: "CredCompras", description: "Atualize a página para conferir as condições aprovadas antes de concluir a venda.", action: { label: "Conferir solicitação", href: detailHref } };
    case "rejected": return { title: "Solicitação recusada", owner: null, description: "A decisão e o histórico continuam disponíveis nesta ficha." };
    case "cancelled": return { title: "Solicitação cancelada", owner: null, description: "O motivo do cancelamento continua disponível no histórico." };
    case "sale_completed": return { title: "Venda indisponível", owner: "CredCompras", description: "Se os dados da venda continuarem indisponíveis, fale com a CredCompras.", action: { label: "Conferir solicitação", href: detailHref } };
    default: return { title: "Situação da solicitação indisponível", owner: null, description: "Atualize a página para tentar consultar novamente.", action: { label: "Conferir solicitação", href: detailHref } };
  }
}

// sale.links_sent is recorded before the provider is contacted, even if link creation later fails.
export function storeSaleLinkGuidance({ active, attempted, unavailable }: {
  active: boolean;
  attempted: boolean;
  unavailable: boolean;
}) {
  if (unavailable) return "Não foi possível conferir o link ou o histórico de envio. Atualize a página antes de tentar de novo.";
  if (attempted && active) return "A tentativa de envio não confirma a entrega. Confira com o cliente antes de reenviar ou mostre o QR no balcão.";
  if (attempted) return "Houve uma tentativa de envio, mas não há link ativo. Gere um novo QR ou envie um novo link ao contato cadastrado.";
  if (active) return "Há um link ativo sem tentativa de envio registrada. Mostre o QR ao cliente ou use um contato cadastrado.";
  return "Ainda não há link ativo nem tentativa registrada. Gere o QR ou envie o link ao contato cadastrado.";
}

/** Presentation only. Each linked page still decides what the current user can do. */
export function storeSaleStep({
  detailHref, saleHref, approved, approvalUntil, sale, contractStatus, contractUnavailable, contractRestricted, canAccept, canComplete, canEditDelivery, delivery, deliveryUnavailable, advance,
}: {
  detailHref: string;
  saleHref: string;
  approved: boolean;
  approvalUntil?: string;
  sale: { status: string; entry_cents: number; entry_status: string; entry_charge_method: string | null } | null;
  contractStatus?: string;
  contractUnavailable: boolean;
  contractRestricted?: boolean;
  canAccept: boolean;
  canComplete: boolean;
  canEditDelivery: boolean;
  delivery: { delivered_on: string | null; scheduled_on: string | null } | null;
  deliveryUnavailable: boolean;
  advance?: { status?: string; missingAccount?: boolean; unavailable?: boolean };
}): StoreSaleStep | null {
  if (!sale) return approved ? {
    title: "Solicitação aprovada",
    owner: "Loja",
    deadline: approvalUntil,
    description: canComplete ? "Confira as condições aprovadas e o primeiro vencimento com o cliente." : "O responsável ou outra pessoa com autorização de venda precisa concluir esta etapa.",
    action: canComplete ? { label: "Concluir venda", href: `${saleHref}#confirmar-venda` } : undefined,
  } : null;
  if (sale.status !== "active") return { title: "Venda cancelada", owner: null, description: "A venda permanece disponível para consulta no histórico." };
  if (contractRestricted) return {
    title: "Contrato com acesso restrito",
    owner: "Loja",
    description: "Uma pessoa com acesso aos documentos pode conferir o contrato e acompanhar o aceite.",
  };
  if (contractUnavailable) return {
    title: "Status do contrato indisponível",
    owner: "Loja",
    description: "Tente consultar novamente antes de orientar o cliente.",
    action: { label: "Conferir contrato", href: `${detailHref}#contrato-status` },
  };
  if (contractStatus === "pending") return {
    title: "Aguardando aceite do cliente",
    owner: "Cliente e loja",
    description: canAccept ? "Confira o link de aceite e acompanhe a assinatura do cliente." : "Uma pessoa da loja com acesso ao aceite pode enviar o link para o cliente assinar.",
    action: canAccept ? { label: "Acompanhar aceite", href: `${saleHref}#contrato` } : undefined,
  };
  if (contractStatus !== "accepted") return {
    title: contractStatus === "cancelled" ? "Contrato cancelado" : "Contrato indisponível",
    owner: "CredCompras",
    description: "Peça à CredCompras para conferir a situação da venda.",
    action: { label: "Conferir contrato", href: `${detailHref}#contrato-status` },
  };
  if (sale.entry_cents > 0 && sale.entry_status === "pending") {
    const storeRemittance = sale.entry_charge_method === "store_pix";
    return {
      title: storeRemittance ? "Envio da entrada pendente" : "Entrada pendente",
      owner: storeRemittance ? "Loja" : "Cliente e loja",
      description: !canComplete ? "Peça a uma pessoa com autorização para cuidar da entrada." : storeRemittance ? "A loja recebeu a entrada do cliente e precisa enviá-la à CredCompras." : "Confira as opções para o cliente pagar ou para registrar uma entrada recebida.",
      action: canComplete ? { label: storeRemittance ? "Enviar entrada" : "Ver opções da entrada", href: `${saleHref}#pagamento-entrada` } : undefined,
    };
  }
  if (deliveryUnavailable) return {
    title: "Status da entrega indisponível",
    owner: "Loja",
    description: "Confira os dados da entrega antes de registrar um novo andamento.",
    action: canEditDelivery ? { label: "Conferir a entrega", href: `${detailHref}#entrega` } : undefined,
  };
  if (!delivery?.delivered_on) return {
    title: delivery?.scheduled_on ? "Entrega agendada" : "Venda pronta para acompanhamento",
    owner: "Loja",
    deadline: delivery?.scheduled_on ?? undefined,
    description: canEditDelivery ? "Acompanhe o carnê e registre a entrega do produto quando ela acontecer." : "Uma pessoa com acesso ao pós-venda pode acompanhar a entrega do produto.",
    action: canEditDelivery ? { label: delivery?.scheduled_on ? "Ver entrega agendada" : "Ver opções de entrega", href: `${detailHref}#entrega` } : undefined,
  };
  if (advance) {
    const action = { label: "Ver antecipação", href: `${detailHref}#antecipacao` };
    if (advance.unavailable) return { title: "Antecipação indisponível", owner: "CredCompras", description: "Consulte novamente a situação da antecipação.", action };
    const progress = advanceProgress({ sale, contract: { status: "accepted" }, payout: advance.status ? { status: advance.status } : null, hasPayoutAccount: !advance.missingAccount });
    const owner = ["approval-no-account", "released-no-account"].includes(progress.key) ? "Loja" : ["completed", "cancelled"].includes(progress.key) ? null : "CredCompras";
    return {
      title: "Acompanhar antecipação",
      owner,
      description: `${progress.situation}. ${owner ? progress.next : progress.why}`,
      action,
    };
  }
  return {
    title: "Entrega registrada",
    owner: null,
    description: "O carnê e o resumo da compra ficam disponíveis para consulta.",
    action: { label: "Ver carnê e resumo", href: `${saleHref}#carne` },
  };
}
