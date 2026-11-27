export const allowedTypes = ["application/pdf", "image/jpeg", "image/png"];
export const maxFileSize = 20 * 1024 * 1024;
export const maxIdentityFileSize = 15 * 1024 * 1024;

export const COMPANY_REPRESENTATION = { group: "income", label: "Comprovante de poderes de representação", slots: ["other_income"], all: true };
export const STATEMENT_LAYOUTS = {
  separate: [[1], [2], [3]],
  recent: [[1, 2], [3]],
  older: [[1], [2, 3]],
  combined: [[1, 2, 3]],
};
export const statementSlot = (number: number) => `bank_statement_${number}`;
export type StatementLayout = keyof typeof STATEMENT_LAYOUTS;

/** "outubro de 2026" for a YYYY-MM month (UTC, so server and browser render the same text). */
export const monthLabel = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));

export type SendState = "fila" | "enviando" | "enviado";
