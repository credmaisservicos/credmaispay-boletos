// Where a sale's advance (what the store receives) stands, read from the real records: sale, contract, entry and payout.
// The advance does not wait for the customer's installments: it needs the accepted contract and, if there is an entry, the paid entry.
// No balance is invented: amounts are "previsto" until the transfer completes.

export const INSTALLMENTS_NOTE = "As parcelas do cliente são cobradas à parte e não atrasam a antecipação da loja.";
export const PAYOUT_DISPUTE_LABEL = "Contestar antecipação";

/**
 * @param {{ sale?: { status: string, entry_cents: number, entry_status: string, entry_charge_method?: string | null } | null,
 *           contract?: { status: string } | null,
 *           payout?: { status: string } | null,
 *           hasPayoutAccount?: boolean }} input
 * @returns {{ key: string, tone: "wait" | "ok" | "bad" | "done", situation: string, next: string, why: string }}
 */
export function advanceProgress({ sale, contract, payout, hasPayoutAccount = true }) {
  const status = payout?.status;
  if (status === "completed") return { key: "completed", tone: "done", situation: "Enviada para a conta da loja", next: "Nada a fazer.", why: "O Pix foi concluído." };
  if (status === "cancelled") return { key: "cancelled", tone: "bad", situation: "Antecipação cancelada", next: "Nada a fazer.", why: "A venda foi cancelada antes do envio." };
  if (status === "failed") return { key: "review", tone: "bad", situation: "Envio em revisão", next: "A CredMaisPay está verificando. Se demorar, fale com o suporte.", why: "O banco não confirmou o Pix; nada foi perdido." };
  if (status === "processing") return { key: "processing", tone: "wait", situation: "Transferência em processamento", next: "Aguarde a confirmação do envio pela CredMaisPay.", why: "A transferência ainda não tem confirmação do banco." };
  if (status === "pending") return hasPayoutAccount
    ? { key: "released", tone: "wait", situation: "Aprovada, aguardando envio", next: "A CredMaisPay envia para a conta cadastrada.", why: "A antecipação foi aprovada e aguarda a transferência." }
    : { key: "released-no-account", tone: "wait", situation: "Aprovada, falta a conta de recebimento", next: "Peça a conferência da conta de recebimento da loja.", why: "A CredMaisPay precisa de uma conta cadastrada para enviar o valor." };
  if (status === "awaiting_approval") {
    return hasPayoutAccount
      ? { key: "approval", tone: "wait", situation: "Em aprovação pela CredMaisPay", next: "Aguarde a conferência da venda.", why: "O contrato foi aceito e a entrada, se houver, foi paga; a CredMaisPay confere antes de liberar." }
      : { key: "approval-no-account", tone: "wait", situation: "Em aprovação, falta a conta de recebimento", next: "Envie a chave Pix da loja pelo suporte.", why: "Sem a conta de recebimento a CredMaisPay não consegue enviar o valor." };
  }
  if (!sale) return { key: "no-sale", tone: "wait", situation: "Ainda não há venda", next: "Conclua a venda da solicitação aprovada.", why: "A antecipação nasce da venda concluída." };
  if (sale.status === "cancelled") return { key: "sale-cancelled", tone: "bad", situation: "Venda cancelada", next: "Nada a fazer.", why: "Venda cancelada não gera antecipação." };
  if (!contract || contract.status === "cancelled") return { key: "no-contract", tone: "wait", situation: "Sem contrato para aceitar", next: "Gere ou reenvie o contrato para o cliente aceitar.", why: "A antecipação só nasce depois que o cliente aceita o contrato." };
  if (contract.status !== "accepted") return { key: "awaiting-accept", tone: "wait", situation: "Aguardando o aceite do cliente", next: "Peça ao cliente para aceitar o contrato.", why: "A antecipação nasce depois do aceite do contrato." };
  if (Number(sale.entry_cents) > 0 && sale.entry_status !== "paid") return sale.entry_charge_method === "store_pix"
    ? { key: "entry-pending", tone: "wait", situation: "Aguardando o envio da entrada", next: "Envie a entrada à CredMaisPay por Pix.", why: "A antecipação é liberada após confirmar o envio da entrada." }
    : { key: "entry-pending", tone: "wait", situation: "Aguardando a entrada", next: "O cliente precisa pagar a entrada.", why: "Com entrada, a antecipação nasce depois que ela é paga." };
  return { key: "ready", tone: "wait", situation: "Antecipação sendo gerada", next: "Atualize a página em instantes.", why: "Contrato aceito e entrada em dia: a antecipação aparece sozinha." };
}

/** Timeline steps of the same sale for the detail card: contract, entry (if any), approval, transfer. */
export function advanceSteps({ sale, contract, payout }) {
  const hasEntry = Number(sale?.entry_cents ?? 0) > 0;
  const approved = Boolean(payout?.approved_at) || ["pending", "processing", "completed", "failed"].includes(payout?.status ?? "");
  const dead = payout?.status === "cancelled" || sale?.status === "cancelled";
  return [
    { key: "contract", label: "Contrato aceito pelo cliente", done: contract?.status === "accepted" },
    ...(hasEntry ? [{ key: "entry", label: sale?.entry_charge_method === "store_pix" ? "Envio da entrada à CredMaisPay" : "Entrada paga", done: sale?.entry_status === "paid" }] : []),
    { key: "approval", label: "Aprovada pela CredMaisPay", done: approved },
    { key: "transfer", label: dead ? "Cancelada" : "Enviada para a conta da loja", done: payout?.status === "completed" },
  ];
}
