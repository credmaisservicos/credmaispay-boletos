export const phoneDocumentSlots = [
  { slot: "identity", label: "RG ou CNH (frente e verso na mesma foto)" },
  { slot: "address", label: "Comprovante de endereço" },
  { slot: "bank_statement_1", label: "Extrato bancário (mês mais recente)" },
  { slot: "bank_statement_2", label: "Extrato do mês anterior" },
  { slot: "bank_statement_3", label: "Extrato de 2 meses antes" },
  { slot: "payslip", label: "Holerite ou outro comprovante de renda" },
];

export function requestedPhoneSlots(value: string | string[] | undefined): string[] | null {
  if (value === undefined) return [];
  if (typeof value !== "string" || value.length > 160) return null;
  const requested = value.split(",");
  const valid = phoneDocumentSlots.map(({ slot }) => slot).filter((slot) => requested.includes(slot));
  return valid.length > 0 ? valid : null;
}

/** Required set for a new proposal (mirrors submitApplication): identity, address, 3 statements and a separate proof of income. */
export function phoneChecklist(done: { has(slot: string): boolean }) {
  const statements = ["bank_statement_1", "bank_statement_2", "bank_statement_3"].filter((slot) => done.has(slot)).length;
  return [
    { label: "Identidade", done: done.has("identity"), detail: "" },
    { label: "Endereço", done: done.has("address"), detail: "" },
    { label: "Extratos", done: statements === 3, detail: `${statements} de 3` },
    { label: "Renda", done: done.has("payslip"), detail: "" },
  ];
}
