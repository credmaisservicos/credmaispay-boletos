export type PaymentLinkReceipt = {
  item_id: string;
  kind: "parcela" | "acordo" | "lote";
  items?: { number: number; amount_cents: number }[];
  number: number;
  is_entry: boolean;
  paid_amount_cents: number;
  paid_at: string;
};

export type PaymentLinkReceipts = { status: "ok"; receipts: PaymentLinkReceipt[] } | { status: "expired" };

export function paymentLinkReceiptLabel(receipt: PaymentLinkReceipt) {
  if (receipt.kind === "lote") return "Pix de várias parcelas";
  if (receipt.kind === "parcela") return `Parcela ${receipt.number}`;
  return receipt.is_entry ? "Entrada do acordo" : `Parcela ${receipt.number} do acordo`;
}
