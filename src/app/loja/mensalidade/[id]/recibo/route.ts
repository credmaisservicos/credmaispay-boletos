import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { textPdf } from "@/lib/pdf";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";

const privacy = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };
const receipt = z.object({
  fee_id: z.uuid(), store_name: z.string(), amount_cents: z.number().int().positive(), reference_month: z.iso.date(), due_on: z.iso.date(),
  paid_at: z.string().refine(value => Number.isFinite(Date.parse(value))), paid_on: z.iso.date(), paid_method: z.enum(["bank", "manual"]).nullable(),
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return new Response("Recibo indisponível.", { status: 404, headers: privacy });
  const feeId = id.data.toLowerCase();
  const context = await getAccessContext();
  const membership = context?.membership;
  if (!context || !membership?.active || !membership.store_id || !["store_admin", "store_staff"].includes(membership.role)
    || !storeCan(membership, "mensalidade_ler")) return new Response("Acesso negado.", { status: 403, headers: privacy });

  const { data, error } = await context.client.rpc("store_monthly_fee_receipt", { p_fee_id: feeId });
  if (error) return new Response("Não foi possível consultar o recibo.", { status: error.code === "42501" ? 403 : 503, headers: privacy });
  const result = receipt.safeParse(data);
  if (!result.success || result.data.fee_id !== feeId) return new Response("Recibo indisponível.", { status: 404, headers: privacy });
  const item = result.data;
  const body = [
    "Mensalidade paga",
    `Unidade ${item.store_name}`,
    `Referência ${formatDay(item.reference_month)}`,
    `Vencimento ${formatDay(item.due_on)}`,
    `Valor recebido ${formatCents(item.amount_cents)}`,
    item.paid_method === "manual" ? `Baixa manual referente a ${formatDay(item.paid_on)}` : `Pagamento registrado em ${formatDateTime(item.paid_at)}`,
    `Identificador da cobrança ${item.fee_id}`,
  ].join("\n").replace(/\S{60}(?=\S)/g, "$&\n");
  const pdf = textPdf({ title: "Recibo de mensalidade", body, footer: "CredMaisPay · Mensalidade", layout: "contract" });
  return new Response(new Uint8Array(pdf), { headers: {
    ...privacy, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="mensalidade-${item.fee_id}.pdf"`,
  } });
}
