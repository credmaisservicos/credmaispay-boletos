export type PaymentLinkReceipt = {
  item_id: string;
  kind: "parcela" | "acordo";
  number: number;
  is_entry: boolean;
  paid_amount_cents: number;
  paid_at: string;
};

export type PaymentLinkReceipts = { status: "ok"; receipts: PaymentLinkReceipt[] } | { status: "expired" };

export function paymentLinkReceiptLabel(receipt: PaymentLinkReceipt) {
  if (receipt.kind === "parcela") return `Parcela ${receipt.number}`;
  return receipt.is_entry ? "Entrada do acordo" : `Parcela ${receipt.number} do acordo`;
}
