/** Datasets of the operator report builder: table, embedded relations, date column and the columns a user can pick. */
type Row = Record<string, unknown> & {
  stores?: { name?: string } | null;
  customers?: { full_name?: string; cpf?: string } | null;
  applications?: { protocol?: string; customers?: { full_name?: string; cpf?: string } | null } | null;
  sales?: { applications?: { protocol?: string; customers?: { full_name?: string; cpf?: string } | null } | null } | null;
};
const money = (value: unknown) => (Number(value ?? 0) / 100).toFixed(2).replace(".", ",");
const day = (value: unknown) => typeof value === "string" ? value.slice(0, 10).split("-").reverse().join("/") : "";
const text = (value: unknown) => value == null ? "" : String(value);

export type Dataset = { label: string; table: string; select: string; date: string; statuses: Record<string, string>; columns: Record<string, [string, (row: Row) => string]> };

export const DATASETS: Record<string, Dataset> = {
  vendas: {
    label: "Vendas", table: "sales", date: "created_at",
    select: "created_at, status, sale_amount_cents, entry_cents, installment_count, installment_cents, total_installments_cents, stores(name), applications(protocol, customers(full_name, cpf))",
    statuses: { active: "Ativa", paid: "Quitada", cancelled: "Cancelada" },
    columns: {
      data: ["Data", (row) => day(row.created_at)],
      loja: ["Loja", (row) => text(row.stores?.name)],
      protocolo: ["Protocolo", (row) => text(row.applications?.protocol)],
      cliente: ["Cliente", (row) => text(row.applications?.customers?.full_name)],
      cpf: ["CPF", (row) => text(row.applications?.customers?.cpf)],
      valor: ["Valor da venda (R$)", (row) => money(row.sale_amount_cents)],
      entrada: ["Entrada (R$)", (row) => money(row.entry_cents)],
      parcelas: ["Parcelas", (row) => text(row.installment_count)],
      parcela: ["Valor da parcela (R$)", (row) => money(row.installment_cents)],
      total: ["Total parcelado (R$)", (row) => money(row.total_installments_cents)],
      status: ["Situação", (row) => DATASETS.vendas.statuses[text(row.status)] ?? text(row.status)],
    },
  },
  parcelas: {
    label: "Parcelas", table: "installments", date: "due_on",
    select: "due_on, installment_number, amount_cents, status, paid_at, stores(name), sales(applications(protocol, customers(full_name, cpf)))",
    statuses: { scheduled: "Agendada", issued: "Emitida", sent: "Enviada", paid: "Paga", overdue: "Vencida", failed: "Falhou", cancelled: "Cancelada" },
    columns: {
      vencimento: ["Vencimento", (row) => day(row.due_on)],
      loja: ["Loja", (row) => text(row.stores?.name)],
      protocolo: ["Protocolo", (row) => text(row.sales?.applications?.protocol)],
      cliente: ["Cliente", (row) => text(row.sales?.applications?.customers?.full_name)],
      cpf: ["CPF", (row) => text(row.sales?.applications?.customers?.cpf)],
      numero: ["Parcela", (row) => text(row.installment_number)],
      valor: ["Valor (R$)", (row) => money(row.amount_cents)],
      status: ["Situação", (row) => DATASETS.parcelas.statuses[text(row.status)] ?? text(row.status)],
      pagamento: ["Pago em", (row) => day(row.paid_at)],
    },
  },
  solicitacoes: {
    label: "Solicitações", table: "applications", date: "created_at",
    select: "created_at, submitted_at, protocol, status, proposed_sale_amount_cents, proposed_installment_count, stores(name), customers(full_name, cpf)",
    statuses: { draft: "Rascunho", submitted: "Enviada", in_review: "Em análise", needs_information: "Pendência", approved: "Aprovada", rejected: "Recusada", sale_completed: "Venda concluída", cancelled: "Cancelada" },
    columns: {
      data: ["Criada em", (row) => day(row.created_at)],
      envio: ["Enviada em", (row) => day(row.submitted_at)],
      loja: ["Loja", (row) => text(row.stores?.name)],
      protocolo: ["Protocolo", (row) => text(row.protocol)],
      cliente: ["Cliente", (row) => text(row.customers?.full_name)],
      cpf: ["CPF", (row) => text(row.customers?.cpf)],
      valor: ["Valor proposto (R$)", (row) => money(row.proposed_sale_amount_cents)],
      parcelas: ["Parcelas", (row) => text(row.proposed_installment_count)],
      status: ["Situação", (row) => DATASETS.solicitacoes.statuses[text(row.status)] ?? text(row.status)],
    },
  },
};

/** CSV cell for pt-BR spreadsheets (semicolon), neutralizing formula injection. */
export const csvCell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
