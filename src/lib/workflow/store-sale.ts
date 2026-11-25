export type StoreSaleStep = {
  title: string;
  owner: "Loja" | "Cliente e loja" | "CredMaisPay";
  description: string;
  deadline?: string;
  action?: { label: string; href: string };
};

/** Presentation only. Each linked page still decides what the current user can do. */
export function storeSaleStep({
  detailHref, saleHref, approved, approvalUntil, sale, contractStatus, contractUnavailable, contractRestricted, canAccept, canComplete, canEditDelivery, delivery, deliveryUnavailable,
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
}): StoreSaleStep | null {
  if (!sale) return approved ? {
    title: "Venda aprovada",
    owner: "Loja",
    deadline: approvalUntil,
    description: canComplete ? "Confira as condições aprovadas e o primeiro vencimento com o cliente." : "O responsável ou outra pessoa com autorização de venda precisa concluir esta etapa.",
    action: canComplete ? { label: "Concluir venda", href: `${saleHref}#confirmar-venda` } : undefined,
  } : null;
  if (sale.status !== "active") return null;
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
    description: canAccept ? "Envie o link pelo WhatsApp ou e-mail cadastrado, ou mostre o QR ao cliente." : "Uma pessoa da loja com acesso ao aceite pode enviar o link para o cliente assinar.",
    action: canAccept ? { label: "Enviar link de aceite", href: `${saleHref}#contrato` } : undefined,
  };
  if (contractStatus !== "accepted") return {
    title: contractStatus === "cancelled" ? "Contrato cancelado" : "Aguardando geração do contrato",
    owner: "CredMaisPay",
    description: contractStatus === "cancelled" ? "Peça à CredMaisPay para conferir a situação da venda." : "A CredMaisPay precisa disponibilizar o contrato para o cliente.",
    action: { label: "Conferir contrato", href: `${detailHref}#contrato-status` },
  };
  if (sale.entry_cents > 0 && sale.entry_status === "pending") {
    const storeRemittance = sale.entry_charge_method === "store_pix";
    return {
      title: storeRemittance ? "Repasse da entrada pendente" : "Entrada pendente",
      owner: storeRemittance ? "Loja" : "Cliente e loja",
      description: !canComplete ? "Peça a uma pessoa com autorização para cuidar da entrada." : storeRemittance ? "A loja recebeu a entrada do cliente e precisa repassá-la à CredMaisPay." : "Confira as opções para o cliente pagar ou para registrar uma entrada recebida.",
      action: canComplete ? { label: storeRemittance ? "Ver opções de repasse" : "Ver opções da entrada", href: `${saleHref}#pagamento-entrada` } : undefined,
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
  return {
    title: "Entrega registrada",
    owner: "Loja",
    description: "O carnê e o resumo da compra ficam disponíveis para consulta.",
    action: { label: "Ver carnê e resumo", href: `${saleHref}#carne` },
  };
}
