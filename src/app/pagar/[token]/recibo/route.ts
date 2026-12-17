import { z } from "zod";
import { paymentLinkReceiptLabel, type PaymentLinkReceipts } from "@/lib/customer/payment-link-receipts";
import { textPdf } from "@/lib/pdf";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const privacyHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { searchParams } = new URL(request.url);
  const item = z.uuid().safeParse(searchParams.get("item"));
  const kind = searchParams.get("tipo");
  const unavailable = () => new Response("Recibo indisponível para este link. Consulte os documentos no app do cliente.", { status: 404, headers: privacyHeaders });
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !item.success || (kind !== "parcela" && kind !== "acordo" && kind !== "lote")) return unavailable();

  const itemId = item.data.toLowerCase();
  const lookup = await readPublicRpc<PaymentLinkReceipts>("pay_link_receipts", { p_token: token, p_item_id: itemId, p_kind: kind });
  if (lookup.status === "unavailable") {
    return new Response("Não foi possível consultar o recibo agora. Tente novamente em instantes.", { status: 503, headers: privacyHeaders });
  }
  if (lookup.data?.status === "expired") {
    return new Response("Este link de pagamento expirou. Consulte os recibos no app do cliente.", { status: 410, headers: privacyHeaders });
  }
  const receipt = lookup.data?.receipts.length === 1 ? lookup.data.receipts[0] : null;
  if (!receipt || receipt.item_id !== itemId || receipt.kind !== kind) return unavailable();

  const breakdown = receipt.items?.map(item => `Parcela ${item.number}: ${formatCents(item.amount_cents)}`).join("\n");
  const pdf = textPdf({
    title: "Recibo de pagamento",
    body: `${paymentLinkReceiptLabel(receipt)}\nValor recebido: ${formatCents(receipt.paid_amount_cents)}\nPagamento registrado em: ${formatDateTime(receipt.paid_at)}\n\n${breakdown ? breakdown + "\n\n" : ""}Via do link de pagamento. A via completa está disponível no app do cliente.`,
    footer: "CredCompras",
  });
  return new Response(Buffer.from(pdf), {
    headers: { ...privacyHeaders, "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="recibo-de-pagamento.pdf"' },
  });
}
