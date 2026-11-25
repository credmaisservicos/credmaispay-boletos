import type { OpenItem } from "@/lib/customer/session";

export function paymentAction(item: OpenItem, proofPending: ReadonlySet<string>, updating: ReadonlySet<string>, pixEnabled: boolean) {
  const id = item.purchase.sale_id;
  if (proofPending.has(id)) return "review";
  if (updating.has(id)) return "updating";
  if (item.pix || item.boleto_url?.startsWith("https://") || item.digitable_line) return "ready";
  if (item.pix === undefined && pixEnabled && !item.has_boleto_charge && (item.number !== undefined || item.agreementNumber !== undefined)) return "ready";
  return "awaiting";
}

export function homePaymentFocus(items: OpenItem[], proofPending: ReadonlySet<string>, updating: ReadonlySet<string>, pixEnabled: boolean) {
  const candidates = items.map((item) => ({ item, kind: paymentAction(item, proofPending, updating, pixEnabled) }));
  return candidates.find(({ kind, item }) => kind === "ready" && item.late)
    ?? candidates.find(({ kind }) => kind === "ready")
    ?? candidates.find(({ kind }) => kind === "review")
    ?? candidates.find(({ kind }) => kind === "updating")
    ?? candidates[0]
    ?? null;
}
