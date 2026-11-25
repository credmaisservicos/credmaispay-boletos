export const phoneDocumentSlots = [
  { slot: "identity", label: "RG ou CNH (frente e verso na mesma foto)" },
  { slot: "address", label: "Comprovante de endereço" },
  { slot: "bank_statement_1", label: "Extrato bancário (mês mais recente)" },
  { slot: "bank_statement_2", label: "Extrato do mês anterior" },
  { slot: "bank_statement_3", label: "Extrato de 2 meses antes" },
  { slot: "payslip", label: "Holerite ou outro comprovante de renda" },
];

export function phoneDocumentSlotsFor(company: boolean) {
  if (!company) return phoneDocumentSlots;
  const labels: Record<string, string> = {
    identity: "RG ou CNH do representante (frente e verso na mesma foto)",
    address: "Comprovante de endereço da empresa",
    bank_statement_1: "Extrato bancário da empresa (mês mais recente)",
    bank_statement_2: "Extrato da empresa do mês anterior",
    bank_statement_3: "Extrato da empresa de 2 meses antes",
  };
  return phoneDocumentSlots.map(item => item.slot === "payslip"
    ? { slot: "other_income", label: "Comprovante de poderes de representação (contrato social ou procuração)" }
    : { ...item, label: labels[item.slot] ?? item.label });
}

export function requestedPhoneSlots(value: string | string[] | undefined, company = false): string[] | null {
  if (value === undefined) return [];
  if (typeof value !== "string" || value.length > 160) return null;
  const requested = value.split(",");
  const valid = phoneDocumentSlotsFor(company).map(({ slot }) => slot).filter((slot) => requested.includes(slot));
  return valid.length > 0 ? valid : null;
}

/** Required documents for a new individual or company proposal. */
export function phoneChecklist(done: { has(slot: string): boolean }, company = false) {
  const statements = ["bank_statement_1", "bank_statement_2", "bank_statement_3"].filter((slot) => done.has(slot)).length;
  return [
    { label: "Identidade", done: done.has("identity"), detail: "" },
    { label: "Endereço", done: done.has("address"), detail: "" },
    { label: "Extratos", done: statements === 3, detail: `${statements} de 3` },
    { label: company ? "Poderes de representação" : "Renda", done: done.has(company ? "other_income" : "payslip"), detail: "" },
  ];
}
