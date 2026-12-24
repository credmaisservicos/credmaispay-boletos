import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { effectiveDueOn, lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { textPdf } from "@/lib/pdf";

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const day = (iso: string) => iso.split("-").reverse().join("/");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/**
 * Collection letter (friendly) or extrajudicial notice (formal) for one sale, as PDF, with the overdue
 * installments and the amount updated today. Operator session; data read with RLS.
 */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const url = new URL(request.url);
  const saleId = url.searchParams.get("venda") ?? "";
  const formal = url.searchParams.get("tipo") === "notificacao";
  if (!/^[0-9a-f-]{36}$/i.test(saleId)) return new Response("Venda inválida.", { status: 400 });
  const client = context.client;
  const { data: sale } = await client.from("sales").select("id, application_id, store_id, created_at, late_fee_bps, late_interest_monthly_bps").eq("id", saleId).maybeSingle();
  if (!sale) return new Response("Venda não encontrada.", { status: 404 });
  const [{ data: application }, { data: items }, { data: store }, { data: settings }, { data: policyRow, error: policyError }] = await Promise.all([
    client.from("applications").select("protocol, customer_id, sale_description").eq("id", sale.application_id).maybeSingle(),
    client.from("installments").select("installment_number, due_on, amount_cents, digitable_line").eq("sale_id", saleId).not("status", "in", "(paid,cancelled)").is("agreement_id", null).lt("due_on", today()).order("due_on"),
    client.from("stores").select("name").eq("id", sale.store_id).maybeSingle(),
    client.from("platform_settings").select("beneficiary_legal_name, beneficiary_cnpj, support_phone, support_email").eq("singleton", true).maybeSingle(),
    client.rpc("collection_policy_calendar"),
  ]);
  if (!application || !items?.length) return new Response("Esta venda não tem parcelas vencidas.", { status: 409 });
  const { data: customer } = await client.from("customers").select("full_name, cpf, address_line, address_number, address_complement, neighborhood, city, state, postal_code").eq("id", application.customer_id).maybeSingle();
  if (!customer) return new Response("Cliente não encontrado.", { status: 404 });
  if (!policyRow || policyError) return new Response("Calendário de cobrança indisponível.", { status: 503 });
  const policy = readCollectionPolicy(policyRow, sale ?? null);
  const lines = items.filter((item) => effectiveDueOn(item.due_on, policy) < today()).map((item) => ({ ...item, updated: Number(item.amount_cents) + lateChargesCents(Number(item.amount_cents), item.due_on, today(), policy) }));
  if (!lines.length) return new Response("Esta venda não tem parcelas vencidas.", { status: 409 });
  const total = lines.reduce((sum, item) => sum + item.updated, 0);
  const creditor = settings?.beneficiary_legal_name ?? "CredCompras";
  const address = [customer.address_line, customer.address_number, customer.address_complement, customer.neighborhood, customer.city && `${customer.city}/${customer.state ?? ""}`, customer.postal_code && `CEP ${customer.postal_code}`].filter(Boolean).join(", ");
  const detail = lines.map((item) => `Parcela ${item.installment_number} · vencimento ${day(item.due_on)} · valor ${money(Number(item.amount_cents))} · atualizado hoje ${money(item.updated)}${item.digitable_line ? `\nLinha digitável: ${item.digitable_line}` : ""}`).join("\n");
  const contact = [settings?.support_phone, settings?.support_email].filter(Boolean).join(" · ");
  const cpf = customer.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  const body = formal
    ? `${customer.full_name}\nCPF ${cpf}\n${address}\n\nREF.: Notificação extrajudicial — débito em atraso — contrato de compra a prazo protocolo ${application.protocol} (${store?.name ?? "loja"}, ${day(sale.created_at.slice(0, 10))}).\n\nPrezado(a) senhor(a),\n\nPela presente, ${creditor}${settings?.beneficiary_cnpj ? `, CNPJ ${settings.beneficiary_cnpj}` : ""}, na qualidade de administradora do crediário, NOTIFICA Vossa Senhoria de que constam em aberto as seguintes parcelas do contrato acima:\n\n${detail}\n\nTotal atualizado até hoje: ${money(total)} (valor original acrescido de multa e juros de mora previstos no contrato).\n\nSolicitamos a regularização no prazo de 10 (dez) dias a contar do recebimento desta, pelos boletos acima ou pelo app do cliente, ou o contato para negociação. Decorrido o prazo sem pagamento ou acordo, poderão ser adotadas as medidas de cobrança cabíveis previstas em lei e no contrato.\n\nCaso o pagamento já tenha sido efetuado, por favor desconsidere esta notificação e, se possível, envie o comprovante.\n\nAtendimento: ${contact || "pelo app do cliente"}\n\n${day(today())}\n\n${creditor}`
    : `Olá, ${customer.full_name.split(" ")[0]}.\n\nTudo bem? Notamos que algumas parcelas da sua compra na ${store?.name ?? "loja"} (protocolo ${application.protocol}) ainda estão em aberto:\n\n${detail}\n\nTotal atualizado hoje: ${money(total)}.\n\nSabemos que imprevistos acontecem. Se estiver difícil pagar agora, fale com a gente: podemos montar um acordo que caiba no seu orçamento.\n\nVocê pode pagar pelos boletos acima ou pelo app do cliente, onde também vê o valor atualizado do dia.\n\nAtendimento: ${contact || "pelo app do cliente"}\n\nSe já pagou, por favor desconsidere esta carta.\n\n${creditor}`;
  const pdf = textPdf({ title: formal ? "Notificação extrajudicial" : "Carta de cobrança", body, footer: `${creditor} · ${application.protocol}` });
  return new Response(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${formal ? "notificacao" : "carta"}-${application.protocol}.pdf"`, "Cache-Control": "no-store" } });
}
