/** The three views of the money the network receives: what is due next, what is late and what was paid. */
export const RECEIVABLE_VIEWS = [
  { key: "proximos", filter: "proximas", label: "Próximos pagamentos", empty: "Nenhuma parcela a vencer." },
  { key: "atrasados", filter: "vencidas", label: "Atrasados", empty: "Nenhuma parcela em atraso." },
  { key: "pagos", filter: "pagas", label: "Pagos", empty: "Nenhuma parcela paga ainda." },
] as const;

export type ReceivableView = (typeof RECEIVABLE_VIEWS)[number];
export const receivableView = (key: string | undefined): ReceivableView => RECEIVABLE_VIEWS.find((item) => item.key === key) ?? RECEIVABLE_VIEWS[0];
