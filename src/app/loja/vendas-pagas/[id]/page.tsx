import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { ErrorNote } from "@/components/ui";
import { PageHeader } from "@/components/chronicle/page-header";
import { ModalAction } from "@/components/modal-action";
import { storeCan } from "@/lib/store/permissions";
import { RetailAftersaleOpenForm, RetailAftersaleUpdateForm } from "@/components/store/retail-aftersale-forms";
import { RetailReceiptPrintButton } from "@/components/store/retail-sale-form";
import { StoreCrumb } from "@/components/store/store-crumb";
import { StoreToast } from "@/components/store/store-toast";
import { requireStoreAny } from "@/lib/store/context";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { retailReceiptMatchesTotal } from "@/lib/store/retail-sales.mjs";
import "../retail-sales.css";

const paymentLabels: Record<string, string> = { cash: "Dinheiro", pix: "Pix", debit_card: "Cartão de débito", credit_card: "Cartão de crédito" };
const kindLabels: Record<string, string> = { warranty: "Garantia", exchange: "Troca", return: "Devolução", repair: "Assistência técnica" };
const statusLabels: Record<string, string> = { open: "Aberto", reviewing: "Em análise", awaiting_customer: "Aguardando cliente", in_progress: "Em andamento", resolved: "Resolvido", rejected: "Não atendido", cancelled: "Cancelado" };
type Sale = { id: string; paid_at: string; payment_method: string; total_cents: number | string; customer_name: string | null; customer_phone: string | null };
type Item = { id: string; product_name: string; variant_attributes: Record<string, string>; quantity: number; unit_price_cents: number | string; total_cents: number | string };
type Case = { id: string; sale_item_id: string; kind: string; status: string; summary: string; created_at: string; updated_at: string };
type Event = { id: string; case_id: string; event_type: string; status: string; notes: string; created_at: string };

export default async function RetailSaleDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ registrada?: string; caso?: string; atualizado?: string; atendimento?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStoreAny(["propostas_ler", "caixa_lancar"]);
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) notFound();
  const { data: saleData, error: saleError } = await client.from("store_retail_sales")
    .select("id,paid_at,payment_method,total_cents,customer_name,customer_phone").eq("store_id", storeId).eq("id", id).maybeSingle();
  if (!saleData && !saleError) notFound();
  const sale = saleData as Sale | null;
  const [{ data: itemData, error: itemError }, { data: caseData, error: caseError }] = await Promise.all([
    client.from("store_retail_sale_items").select("id,product_name,variant_attributes,quantity,unit_price_cents,total_cents")
      .eq("store_id", storeId).eq("sale_id", id).order("created_at"),
    client.from("store_retail_aftersale_cases").select("id,sale_item_id,kind,status,summary,created_at,updated_at")
      .eq("store_id", storeId).eq("sale_id", id).order("created_at", { ascending: false }),
  ]);
  const items = (itemData ?? []) as Item[];
  const receiptReady = !!saleData && !saleError && !itemError && retailReceiptMatchesTotal(saleData.total_cents, items);
  const cases = (caseData ?? []) as Case[];
  const { data: eventData, error: eventError } = cases.length
    ? await client.from("store_retail_aftersale_events").select("id,case_id,event_type,status,notes,created_at")
      .eq("store_id", storeId).in("case_id", cases.map(item => item.id)).order("created_at", { ascending: true }).order("id", { ascending: true })
    : { data: [], error: null };
  const events = (eventData ?? []) as Event[];
  const eventsByCase = new Map<string, Event[]>();
  for (const event of events) eventsByCase.set(event.case_id, [...(eventsByCase.get(event.case_id) ?? []), event]);
  const itemNames = new Map(items.map(item => [item.id, item.product_name]));
  const query = await searchParams;
  const focusCase = cases.find((item) => item.id === query.atendimento);
  const focusTargetId = focusCase ? `caso-${focusCase.id}` : "pos-venda";
  const error = saleError || itemError || caseError || eventError;
  const aftersaleDataReady = !saleError && !itemError && !caseError && !eventError;

  const canEdit = storeCan(membership, "pos_venda_editar");
  return <div className="chronicle-page chronicle-queue store-list-page retail-sales-page retail-sale-detail">
    <PageHeader title="Venda paga" lead={<StoreCrumb parent="Vendas pagas" href="/loja/vendas-pagas">Venda paga</StoreCrumb>}
      description={sale ? `${sale.customer_name || "Venda sem cliente identificado"} · ${formatDateTime(sale.paid_at)}` : "Não foi possível carregar os dados desta venda."}
      actions={receiptReady && <RetailReceiptPrintButton />} />
    {query.registrada && <StoreToast message="Venda registrada. O pagamento foi anotado como recebido pela loja." />}
    {query.caso && <StoreToast message="Atendimento aberto e vinculado ao item." focusTargetId={focusTargetId} />}
    {query.atualizado && <StoreToast key={focusCase?.updated_at} message="Etapa do atendimento atualizada." focusTargetId={focusTargetId} />}
    {error && <ErrorNote retry>Parte dos dados não carregou. Atualize para ver o histórico completo.</ErrorNote>}
    {sale && !saleError && !itemError && !receiptReady && <ErrorNote retry>Os itens não conferem com o total recebido. Atualize a venda antes de imprimir.</ErrorNote>}
    {sale && <div className="retail-detail-workspace">
      <section className="chronicle-widget retail-sale-summary" aria-labelledby="retail-sale-summary-title">
        <header className="retail-receipt-heading"><strong>{storeName}</strong><h2>Comprovante de venda (não fiscal)</h2><p>Identificação: {sale.id}</p><p>{formatDateTime(sale.paid_at)} · {paymentLabels[sale.payment_method] ?? "Forma registrada"}</p>{sale.customer_name && <p>Cliente: {sale.customer_name}</p>}{sale.customer_phone && <p>Telefone: {sale.customer_phone}</p>}</header>
        <div className="chronicle-widget-header"><div><h2 id="retail-sale-summary-title">Resumo da venda</h2><p>{paymentLabels[sale.payment_method] ?? "Forma registrada"}{sale.customer_phone ? ` · ${sale.customer_phone}` : ""}</p></div></div>
        <ul className="retail-line-items">{items.map(item => <li key={item.id}><span><strong>{item.product_name}</strong>{Object.entries(item.variant_attributes).filter(([, value]) => value).length > 0 && <small>{Object.entries(item.variant_attributes).filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`).join(" · ")}</small>}<small>{item.quantity} × {formatCents(Number(item.unit_price_cents))}</small></span><strong>{formatCents(Number(item.total_cents))}</strong></li>)}</ul>
        {!items.length && <p className="queue-empty">Os itens desta venda estão indisponíveis. Atualize antes de imprimir o comprovante.</p>}
        <div className="retail-receipt-total"><span>Total recebido</span><strong>{formatCents(Number(sale.total_cents))}</strong></div>
        <p className="retail-receipt-footer">Comprovante interno da loja. Não substitui documento fiscal.</p>
      </section>
      <section className="chronicle-widget retail-aftersale-section scroll-mt-24" id="pos-venda" tabIndex={-1} aria-labelledby="retail-aftersale-title">
        <div className="chronicle-widget-header"><div><h2 id="retail-aftersale-title">Garantia e pós-venda</h2><p>Abra um atendimento por item e mantenha o histórico das etapas.</p></div></div>
        {!aftersaleDataReady ? <p className="form-error" role="alert">Não foi possível carregar o histórico completo da venda. Atualize a página antes de abrir ou atualizar um atendimento, para evitar atendimento duplicado.</p> : <>
          {cases.length === 0 ? <p className="queue-empty">Nenhum atendimento nesta venda.</p> : <ol className="retail-case-list">
            {cases.map(item => <li id={`caso-${item.id}`} tabIndex={-1} aria-labelledby={`titulo-caso-${item.id}`} aria-describedby={`estado-caso-${item.id}`} className="retail-case-card" key={item.id}>
              <header><div><strong id={`titulo-caso-${item.id}`}>{kindLabels[item.kind] ?? item.kind} · {itemNames.get(item.sale_item_id) ?? "Item da venda"}</strong><p>{item.summary}</p><small className="break-all text-muted">Protocolo {item.id}</small></div><span className="retail-case-status" id={`estado-caso-${item.id}`}>{statusLabels[item.status] ?? item.status}</span></header>
              <ol className="retail-case-events">{(eventsByCase.get(item.id) ?? []).map(event => <li key={event.id}><strong>{statusLabels[event.status] ?? event.status}</strong><small>{formatDateTime(event.created_at)}</small><span>{event.notes}</span></li>)}</ol>
              {canEdit && <RetailAftersaleUpdateForm key={item.updated_at} saleId={id} caseId={item.id} status={item.status} requestKey={randomUUID()} /> }
            </li>)}
          </ol>}
          {canEdit && items.length > 0 && <div className="retail-open-case">
            <h3>Registrar novo atendimento</h3>
            {items.map(item => <ModalAction key={`${item.id}:${cases.length}`} label={`${item.product_name} · ${item.quantity} unidade(s)`}
              title="Abrir atendimento" subtitle={item.product_name} triggerClassName="chronicle-button">
              <RetailAftersaleOpenForm saleId={id} itemId={item.id} requestKey={randomUUID()} />
            </ModalAction>)}
          </div>}
        </>}
        <p className="page-footnote">Os registros organizam o atendimento. Eles não processam reembolso, troca de pagamento nem ajuste de estoque.</p>
      </section>
    </div>}
  </div>;
}
