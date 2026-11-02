export const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
export const dayLong = (value: string) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`)).replace(".", "");
export const dayShort = (value: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T12:00:00Z`));
export const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
export const daysLate = (due: string, today: string) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 86_400_000);
export const KIND_LABELS: Record<string, string> = {
  renegociacao: "Renegociar parcelas", segunda_via: "Segunda via de boleto", atualizar_dados: "Atualizar meus dados", duvida: "Dúvida", outro: "Outro assunto",
  mudar_vencimento: "Mudar o dia de vencimento", cancelamento: "Cancelamento ou devolução", comprovante: "Enviar comprovante de pagamento", golpe: "Avisar sobre golpe",
  nao_reconheco: "Não reconheço esta compra",
};
