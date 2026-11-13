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
