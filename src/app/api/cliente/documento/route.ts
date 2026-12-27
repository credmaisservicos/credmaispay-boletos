import { customerToken, loadCustomerOverview, purchaseOutstandingCents, purchaseReceiptDate } from "@/lib/customer/session";
import { textPdf } from "@/lib/pdf";

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
const day = (value: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(value.length === 10 ? `${value}T12:00:00-03:00` : value));
/** Year of a timestamp in Brazil (a payment at 22h on Dec 31 belongs to that year, not to the next one in UTC). */
const brYear = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso)).slice(0, 4);
const cpfText = (cpf: string) => cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");

/**
 * Customer documents generated from the customer's own data (session checked by the database):
 * payment receipt, payoff statement ("nada consta" of the purchase), "nada consta" of every purchase
 * and the yearly statement.
 */
export async function GET(request: Request) {
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  const token = await customerToken();
  if (backendURL && token) {
    try {
      const base = new URL(backendURL);
      if (["http:", "https:"].includes(base.protocol) && !base.username && !base.password && !base.search && !base.hash) {
        const target = new URL("/api/cliente/documento", base);
        target.search = new URL(request.url).search;
        const result = await fetch(target, { headers: { authorization: `Bearer ${token}` }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5_000) });
        const contentType = result.headers.get("content-type") ?? "";
        const body = await result.arrayBuffer();
        const pdf = new Uint8Array(body);
        const validPdf = result.status === 200 && contentType.toLowerCase().startsWith("application/pdf") && new TextDecoder().decode(pdf.slice(0, 5)) === "%PDF-";
        const validUnauthorized = result.status === 401 && contentType.toLowerCase().startsWith("text/plain");
        if (validPdf || validUnauthorized) {
          const headers = new Headers();
          for (const name of ["content-type", "content-disposition", "cache-control"]) { const value = result.headers.get(name); if (value) headers.set(name, value); }
          return new Response(body, { status: result.status, headers });
        }
      }
    } catch {
      // Keep the current Next document generator available while Go is being rolled out.
    }
  }
  const overview = await loadCustomerOverview();
  if (!overview) return new Response("Entre no app para baixar seus documentos.", { status: 401 });
  const url = new URL(request.url);
  const kind = url.searchParams.get("tipo");
  const support = overview.support?.legal_name ?? "CredCompras";
  const footer = `${support} · documento gerado em ${day(new Date().toISOString())}`;
  const respond = (body: Uint8Array, name: string) => new Response(Buffer.from(body), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });

  if (kind === "compra") {
    const purchase = overview.purchases.find((item) => item.sale_id === url.searchParams.get("compra"));
    if (!purchase) return new Response("Compra não encontrada.", { status: 404 });
    const accepted = purchaseReceiptDate(purchase);
    if (!accepted) return new Response("O comprovante exige uma compra vigente e contrato aceito.", { status: 409 });
    return respond(textPdf({
      title: "Comprovante de compra no crediário",
      body: [
        `Compra: ${purchase.product} · Protocolo ${purchase.protocol}`,
        `Loja: ${purchase.store}`,
        `Contato responsável: ${overview.name}`,
        `Venda registrada em ${day(purchase.created_at)} · Aceite em ${day(accepted)}`,
        "",
        `Valor da compra antes dos acréscimos do parcelamento: ${money(purchase.sale_amount_cents)}`,
        purchase.entry_cents > 0 ? `Entrada prevista: ${money(purchase.entry_cents)}${purchase.entry_status === "paid" ? " · pagamento registrado" : " · aguarda confirmação no sistema"}` : "Sem entrada",
        `Parcelas contratadas: ${purchase.installment_count} · Total parcelado: ${money(purchase.total_installments_cents)}`,
        `Total da compra com parcelamento: ${money(purchase.entry_cents + purchase.total_installments_cents)}`,
        "",
        "Consulte os vencimentos e os recibos de cada pagamento no app da CredCompras.",
      ].join("\n"),
      footer,
    }), `compra-${purchase.sale_id}.pdf`);
  }

  if (kind === "recibo" && url.searchParams.has("lote")) {
    const purchase = overview.purchases.find(item => item.sale_id === url.searchParams.get("compra"));
    const bundle = purchase?.bundle_receipts?.find(item => item.id === url.searchParams.get("lote"));
    if (!purchase || !bundle) return new Response("Pagamento não encontrado.", { status: 404 });
    return respond(textPdf({
      title: "Recibo de Pix de várias parcelas",
      body: [
        `Compra: ${purchase.product} · Protocolo ${purchase.protocol}`,
        `Cliente: ${overview.name} · CPF ${cpfText(overview.cpf)}`,
        `Pagamento registrado em ${day(bundle.paid_at)} · Total ${money(bundle.paid_amount_cents)}`,
        "",
        ...bundle.items.map(item => `Parcela ${item.number}: ${money(item.amount_cents)}`),
      ].join("\n"),
      footer,
    }), `recibo-lote-${bundle.id}.pdf`);
  }

  if (kind === "recibo" && (url.searchParams.has("entrada") || url.searchParams.has("acordo"))) {
    const purchase = overview.purchases.find((item) => item.sale_id === url.searchParams.get("compra"));
    if (!purchase) return new Response("Pagamento não encontrado.", { status: 404 });
    const agreementNumber = Number(url.searchParams.get("acordo"));
    const item = url.searchParams.has("acordo")
      ? purchase.agreement?.installments.find((installment) => installment.number === agreementNumber && installment.status === "paid")
      : purchase.entry_status === "paid" && purchase.entry_cents > 0 ? { is_entry: true, number: 0, due_on: null, paid_at: purchase.entry_paid_at ?? null, paid_amount_cents: purchase.entry_cents, amount_cents: purchase.entry_cents } : undefined;
    if (!item) return new Response("Pagamento não encontrado.", { status: 404 });
    const what = url.searchParams.has("acordo") ? (item.is_entry ? "à entrada do acordo de renegociação" : `à parcela ${item.number} do acordo de renegociação`) : "à entrada";
    return respond(textPdf({
      title: "Recibo de pagamento",
      body: `Recebemos de ${overview.name}, CPF ${cpfText(overview.cpf)}, o valor de ${money(item.paid_amount_cents ?? item.amount_cents)} referente ${what} da compra "${purchase.product}" na ${purchase.store} (protocolo ${purchase.protocol}).\n\n${item.due_on ? `Vencimento: ${day(item.due_on)}\n` : ""}Pagamento registrado em: ${item.paid_at ? day(item.paid_at) : "—"}\n\nEste recibo foi gerado a partir do registro de pagamento no sistema CredCompras.`,
      footer,
    }), `recibo-${purchase.protocol}-${url.searchParams.has("acordo") ? `acordo-${item.number}` : "entrada"}.pdf`);
  }

  if (kind === "recibo") {
    const purchase = overview.purchases.find((item) => item.sale_id === url.searchParams.get("compra"));
    const number = Number(url.searchParams.get("parcela"));
    const item = purchase?.installments.find((installment) => installment.number === number && installment.status === "paid");
    if (!purchase || !item) return new Response("Pagamento não encontrado.", { status: 404 });
    return respond(textPdf({
      title: "Recibo de pagamento",
      body: `Recebemos de ${overview.name}, CPF ${cpfText(overview.cpf)}, o valor de ${money(item.paid_amount_cents ?? item.amount_cents)} referente à parcela ${item.number} de ${purchase.installment_count} da compra "${purchase.product}" na ${purchase.store} (protocolo ${purchase.protocol}).\n\nVencimento: ${day(item.due_on)}\nPagamento registrado em: ${item.paid_at ? day(item.paid_at) : "—"}\n\nEste recibo foi gerado a partir do registro de pagamento no sistema CredCompras.`,
      footer,
    }), `recibo-${purchase.protocol}-parcela-${item.number}.pdf`);
  }

  if (kind === "quitacao") {
    const purchase = overview.purchases.find((item) => item.sale_id === url.searchParams.get("compra"));
    if (!purchase) return new Response("Compra não encontrada.", { status: 404 });
    if (purchase.status === "cancelled" || purchaseOutstandingCents(purchase) !== 0) return new Response("A declaração de quitação fica disponível quando o saldo desta compra for zero.", { status: 409 });
    // Only what was actually paid: installments marked paid (renegotiated or cancelled ones are not), the agreement and the entry.
    const paidInstallments = purchase.installments.filter((item) => item.status === "paid");
    const paidAgreement = (purchase.agreement?.installments ?? []).filter((item) => item.status === "paid");
    const entry = purchase.entry_status === "paid" ? Number(purchase.entry_cents) : 0;
    const paid = paidInstallments.reduce((sum, item) => sum + Number(item.paid_amount_cents ?? item.amount_cents), 0) + paidAgreement.reduce((sum, item) => sum + Number(item.paid_amount_cents ?? item.amount_cents), 0);
    return respond(textPdf({
      title: "Declaração de quitação",
      body: `Declaramos, para os devidos fins, que ${overview.name}, CPF ${cpfText(overview.cpf)}, quitou integralmente a compra "${purchase.product}" realizada na ${purchase.store} em ${day(purchase.created_at)}, protocolo ${purchase.protocol}, no crediário administrado pela ${support}.\n\n${entry ? `Entrada paga: ${money(entry)}\n` : ""}Parcelas pagas: ${paidInstallments.length}${paidAgreement.length ? ` · parcelas do acordo pagas: ${paidAgreement.length}` : ""}\nTotal pago nas parcelas: ${money(paid)}\n\nNada mais é devido em relação a esta compra.`,
      footer,
    }), `quitacao-${purchase.protocol}.pdf`);
  }

  if (kind === "nada-consta") {
    const purchases = overview.purchases.filter((purchase) => purchase.status !== "cancelled");
    if (!purchases.length || purchases.some((purchase) => purchaseOutstandingCents(purchase) !== 0)) return new Response("A declaração de nada consta fica disponível quando todas as compras estiverem quitadas.", { status: 409 });
    return respond(textPdf({
      title: "Declaração de nada consta",
      body: `Declaramos, para os devidos fins, que até a data de emissão deste documento não constam valores em aberto em nome de ${overview.name}, CPF ${cpfText(overview.cpf)}, no crediário administrado pela ${support}.\n\nCompras quitadas:\n${purchases.map((purchase) => `${purchase.protocol}  ${purchase.product}  ${purchase.store}  ${day(purchase.created_at)}`).join("\n")}\n\nNada mais é devido em relação a estas compras.`,
      footer,
    }), "nada-consta.pdf");
  }

  if (kind === "extrato") {
    const year = Number(url.searchParams.get("ano")) || new Date().getFullYear();
    const rows = overview.purchases.flatMap((purchase) => [
      ...purchase.installments.filter((item) => item.status === "paid" && item.paid_at && brYear(item.paid_at) === String(year)).map((item) => ({ at: item.paid_at!, text: `${day(item.paid_at!)}  ${purchase.protocol}  parcela ${item.number}/${purchase.installment_count}  ${money(item.paid_amount_cents ?? item.amount_cents)}`, cents: Number(item.paid_amount_cents ?? item.amount_cents) })),
      ...(purchase.agreement?.installments ?? []).filter((item) => item.status === "paid" && item.paid_at && brYear(item.paid_at) === String(year)).map((item) => ({ at: item.paid_at!, text: `${day(item.paid_at!)}  ${purchase.protocol}  acordo ${item.number}  ${money(item.paid_amount_cents ?? item.amount_cents)}`, cents: Number(item.paid_amount_cents ?? item.amount_cents) })),
    ]).sort((a, b) => a.at.localeCompare(b.at));
    const total = rows.reduce((sum, row) => sum + row.cents, 0);
    return respond(textPdf({
      title: `Extrato de pagamentos ${year}`,
      body: `Cliente: ${overview.name} · CPF ${cpfText(overview.cpf)}\n\n${rows.length ? rows.map((row) => row.text).join("\n") : "Nenhum pagamento registrado neste ano."}\n\nTotal pago em ${year}: ${money(total)}\n\nUse este extrato para controle e, se precisar, para a declaração de imposto de renda.`,
      footer,
    }), `extrato-${year}.pdf`);
  }
  return new Response("Documento inválido.", { status: 400 });
}
