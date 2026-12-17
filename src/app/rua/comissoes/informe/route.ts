import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { validMonth } from "@/lib/customer-field-modules.mjs";
import { fieldGoalMonth } from "@/lib/field-goal-results.mjs";
import { textPdf } from "@/lib/pdf";
import { formatCents } from "@/lib/ui/labels";

type Totals = {
  count: number; pending_cents: number; paid_cents: number; cancelled_cents: number; recovered_cents: number;
  agents: { id: string; name: string }[];
};

const cacheHeaders = { "Cache-Control": "private, no-store" };
const failure = (message: string, status: number) => new Response(message, { status, headers: cacheHeaders });

export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "field_agent") return failure("Acesso negado.", 403);
  const { searchParams } = new URL(request.url);
  const requestedMonth = searchParams.get("mes");
  const rawAgent = searchParams.get("pessoa");
  const agent = rawAgent ? z.uuid().safeParse(rawAgent).data : null;
  if ((requestedMonth !== null && (!validMonth(requestedMonth) || requestedMonth < "2020-01")) || (rawAgent && !agent)) {
    return failure("Confira o mês e a pessoa selecionados.", 400);
  }
  const month = fieldGoalMonth(requestedMonth ?? undefined);
  const { data, error } = await context.client.rpc("field_commission_statement", { p_month: `${month}-01`, p_page: 1, p_status: "", p_agent: agent ?? null });
  if (error?.code === "42501") return failure("Acesso negado.", 403);
  const totals = data as Totals | null;
  if (error || !totals || !Array.isArray(totals.agents) || ![totals.count, totals.pending_cents, totals.paid_cents, totals.cancelled_cents, totals.recovered_cents]
    .every(value => Number.isSafeInteger(value) && value >= 0)) return failure("Não foi possível gerar o informe mensal agora.", 503);
  const person = agent ? totals.agents.find(item => item.id === agent.toLowerCase()) : null;
  if (agent && !person) return failure("Acesso negado.", 403);

  const pdf = textPdf({
    title: "Informe mensal de comissões",
    body: [
      `Mês de geração: ${month.slice(5)}/${month.slice(0, 4)}`,
      person ? `Pessoa: ${person.name}` : "Comissões disponíveis para o seu acesso",
      `Lançamentos: ${totals.count}`,
      "",
      `Em aberto: ${formatCents(totals.pending_cents)}`,
      `Registrado como pago: ${formatCents(totals.paid_cents)}`,
      `Cancelado: ${formatCents(totals.cancelled_cents)}`,
      `Devolução confirmada: ${formatCents(totals.recovered_cents)}`,
      "",
      "O mês de geração segue o horário de Brasília. O registro de pagamento indica baixa interna. A transferência pode ser conferida no extrato bancário.",
    ].join("\n"),
    footer: "CredCompras · Informe interno",
  });
  return new Response(Buffer.from(pdf), { headers: { ...cacheHeaders, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="informe-comissoes-${month}.pdf"` } });
}
