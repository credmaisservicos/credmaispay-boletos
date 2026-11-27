import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { textPdf } from "@/lib/pdf";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const privacy = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };
const receipt = z.object({
  payout_id: z.uuid(), amount_cents: z.number().int().positive(), batch_amount_cents: z.number().int().positive().nullable(),
  confirmed_at: z.string().refine(value => Number.isFinite(Date.parse(value))), store_name: z.string(), protocol: z.string(),
  transfer_id: z.string().regex(/^[A-Za-z0-9_-]{1,120}$/), environment: z.enum(["production", "sandbox"]),
  pix_end_to_end_id: z.string().regex(/^E[0-9A-Za-z]{31}$/).nullable(),
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return new Response("Comprovante indisponível.", { status: 404, headers: privacy });
  const payoutId = id.data.toLowerCase();
  const context = await getAccessContext();
  const membership = context?.membership;
  if (!context || !membership?.active || !membership.store_id || !["store_admin", "store_staff"].includes(membership.role)
    || !storeCan(membership, "repasses_ler")) return new Response("Acesso negado.", { status: 403, headers: privacy });

  const { data, error } = await context.client.rpc("store_payout_receipt", { p_id: payoutId });
  if (error) return new Response("Não foi possível consultar o comprovante.", { status: error.code === "42501" ? 403 : 503, headers: privacy });
  const result = receipt.safeParse(data);
  if (!result.success || result.data.payout_id !== payoutId) return new Response("Comprovante indisponível.", { status: 404, headers: privacy });
  const item = result.data;
  const lines = [
    "Transferência confirmada pelo Asaas",
    `Unidade ${item.store_name}`,
    `Protocolo da venda ${item.protocol}`,
    `Antecipação ${item.payout_id}`,
    `Valor da antecipação ${formatCents(item.amount_cents)}`,
    ...(item.batch_amount_cents === null ? [] : [`Valor total da transferência agrupada ${formatCents(item.batch_amount_cents)}`]),
    `Confirmação registrada em ${formatDateTime(item.confirmed_at)}`,
    `Transferência no Asaas ${item.transfer_id}`,
    ...(item.pix_end_to_end_id ? [`Identificador Pix (End-to-End) ${item.pix_end_to_end_id}`] : []),
  ];
  if (item.environment === "sandbox") lines.unshift("AMBIENTE DE TESTES DO ASAAS");
  const body = lines.join("\n").replace(/\S{60}(?=\S)/g, "$&\n");
  const pdf = textPdf({ title: "Comprovante de antecipação", body, footer: "CredMaisPay · Antecipações", layout: "contract" });
  return new Response(new Uint8Array(pdf), { headers: {
    ...privacy, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="comprovante-${item.payout_id}.pdf"`,
  } });
}
