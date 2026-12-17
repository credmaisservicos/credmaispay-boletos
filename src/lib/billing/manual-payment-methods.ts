/** How a customer paid outside the Asaas charge; saved at the start of the write-off note. */
export const MANUAL_PAYMENT_METHODS = [
  { key: "pix", label: "Pix", hint: "Pix direto na conta" },
  { key: "dinheiro", label: "Dinheiro", hint: "Em espécie" },
  { key: "transferencia", label: "Transferência", hint: "TED ou DOC" },
  { key: "cartao", label: "Cartão", hint: "Débito ou crédito" },
  { key: "deposito", label: "Depósito", hint: "Na conta da CredCompras" },
  { key: "boleto", label: "Boleto pago fora", hint: "Pago, mas o banco não avisou" },
  { key: "outro", label: "Outra forma", hint: "Descreva na observação" },
] as const;

export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number]["key"];

/** "Forma: Pix · <note>", kept within the 300 characters the database accepts. */
export function manualPaymentNote(method: string, note: string) {
  const item = MANUAL_PAYMENT_METHODS.find((entry) => entry.key === method);
  if (!item) return null;
  return `Forma: ${item.label}${note.trim() ? ` · ${note.trim()}` : ""}`.slice(0, 300);
}

export function documentedManualPayment(method: string, reason: string, evidence: string) {
  const validReason = reason.trim();
  const validEvidence = evidence.trim();
  if (validReason.length < 3 || validReason.length > 110 || validEvidence.length < 3 || validEvidence.length > 130) return null;
  return manualPaymentNote(method, `Motivo: ${validReason} · Comprovante: ${validEvidence}`);
}
