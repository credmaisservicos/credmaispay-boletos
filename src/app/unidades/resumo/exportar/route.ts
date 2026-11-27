import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { csvDay, csvResponse } from "@/lib/csv";
import { isPreviewMode } from "@/lib/preview/client";
import { exactNetworkMoney, networkApprovalRate, networkComparisonSchema, networkCreditSchema, networkCreditsOfx } from "@/lib/store/network-export";
import { parseDay, readSummaryFilters } from "@/lib/store/units-summary.mjs";

const headers = { "Cache-Control": "no-store" };
const ofxEnvelope = z.object({ account_id: z.uuid(), network: z.boolean(), rows: networkCreditSchema,
  starts_at: z.string().regex(/^\d{14}$/), ends_at: z.string().regex(/^\d{14}$/) });
const csvEnvelope = z.object({ rows: networkComparisonSchema });

export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || await isPreviewMode()) {
    return new Response("Acesso restrito à administração da matriz.", { status: 403, headers });
  }
  const params = new URL(request.url).searchParams;
  const format = z.enum(["csv", "ofx"]).safeParse(params.get("formato"));
  const fromDay = parseDay(params.get("de")), toDay = parseDay(params.get("ate"));
  const rawUnit = params.get("unidade");
  if (!format.success || !fromDay || !toDay || (rawUnit && !z.uuid().safeParse(rawUnit).success) ||
    ["formato", "de", "ate", "unidade"].some(key => params.getAll(key).length > 1)) {
    return new Response("Confira o formato, o período e a unidade do relatório.", { status: 400, headers });
  }
  const filters = readSummaryFilters({ de: fromDay, ate: toDay, unidade: rawUnit ?? undefined });
  if (filters.invalid) return new Response("Confira o período do relatório.", { status: 400, headers });
  const { data, error } = await context.client.rpc("export_store_network", {
    p_from: filters.from, p_to: filters.to, p_store: filters.unit, p_format: format.data,
  });
  if (error?.code === "42501") return new Response("Acesso restrito à unidade e à rede que você administra.", { status: 403, headers });
  if (error?.code === "54000") return new Response("O recorte tem mais de 5.000 créditos. Selecione um período menor.", { status: 413, headers });
  if (error?.code === "22023") return new Response("Confira o período e o formato do relatório.", { status: 400, headers });
  const unavailable = () => new Response("Não foi possível registrar e gerar o relatório completo.", { status: 503, headers });
  if (error) return unavailable();
  if (format.data === "ofx") {
    const credits = ofxEnvelope.safeParse(data);
    if (!credits.success) return unavailable();
    const body = networkCreditsOfx(credits.data, credits.data.rows, new Date().toISOString());
    return new Response(body, { headers: { ...headers, "Content-Type": "application/x-ofx; charset=utf-8",
      "Content-Disposition": "attachment; filename=\"creditos-rede-credmaispay.ofx\"" } });
  }
  const units = csvEnvelope.safeParse(data);
  if (!units.success) return unavailable();
  return csvResponse("comparativo-rede-credmaispay.csv",
    ["Unidade", "Bairro", "ID da unidade", "De", "Até", "Vendas no crediário", "Crediário (R$)", "Vendas no balcão", "Balcão (R$)",
      "Decisões finais", "Aprovações", "Taxa de aprovação", "Antecipações creditadas", "Antecipações (R$)", "Vendas com atraso informativo"],
    units.data.rows.map(unit => [unit.is_head_office ? `Matriz · ${unit.store_name}` : unit.store_name, unit.neighborhood ?? "", unit.store_id,
      csvDay(filters.from), csvDay(filters.to), unit.sale_count, exactNetworkMoney(unit.sale_cents, ","),
      unit.retail_count, exactNetworkMoney(unit.retail_cents, ","), unit.decided_count, unit.approved_count,
      networkApprovalRate(unit.approved_count, unit.decided_count), unit.advance_count, exactNetworkMoney(unit.advance_cents, ","), unit.late_sales]));
}
