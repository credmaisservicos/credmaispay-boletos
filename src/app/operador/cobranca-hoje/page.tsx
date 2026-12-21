import Link from "next/link";
import { sendCollectionToAll } from "@/app/actions/collection-send";
import { confirmAgreementProposal } from "@/app/actions/wave2";
import { withdrawAgreementProposal } from "@/app/actions/operator-edits";
import { getAnyConnectionState } from "@/lib/whatsapp/evolution";
import { lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { COLLECTION_REASONS, collectionReason, isCollectionReason } from "@/lib/operator/finance-view";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { queryText } from "@/lib/ui/search-params.mjs";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";
import { OperatorCollectionFeedback } from "./operator-collection-interactions";
import { CollectionProtoTable, type CollectionProtoInstallment, type CollectionProtoRow } from "@/components/op/collection-proto";

type Row = CollectionProtoRow & { priority?: number };
type Installment = CollectionProtoInstallment;
type OfferRequest = { id: string; sale_id: string; installment_count: number; part_cents: number; total_cents: number; first_due_on: string; created_at: string; installment_ids: string[] };

export default async function CollectionTodayPage({ searchParams }: { searchParams: Promise<{ cobranca?: string; via?: string; motivo?: string; enviadas?: string; total?: string; baixa?: string; erro?: string; acordo?: string; proposta?: string; contato?: string; razao?: string; loja?: string; q?: string; recorte?: string; abrir?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canSend = operatorCan(membership.operator_role, "finance");
  const today = todayInBrazil();
  const [{ data, error }, { data: policyRow }, { data: offerRows, count: offerCount },] = await Promise.all([
    client.rpc("collection_queue_today"),
    client.rpc("collection_policy_calendar"),
    client.from("agreement_proposals").select("id, sale_id, installment_count, part_cents, total_cents, first_due_on, created_at, installment_ids", { count: "exact" }).eq("origin", "customer").eq("status", "accepted").order("created_at").order("id").limit(50),
  ]);
  const offers = (offerRows ?? []) as OfferRequest[];
  const { data: offerSales } = offers.length ? await client.from("sales").select("id, application_id").in("id", offers.map((row) => row.sale_id)) : { data: [] as { id: string; application_id: string }[] };
  const { data: offerApps } = offerSales?.length ? await client.from("applications").select("id, protocol, customer_id").in("id", offerSales.map((row) => row.application_id)) : { data: [] as { id: string; protocol: string; customer_id: string }[] };
  const { data: offerCustomers } = offerApps?.length ? await client.from("customers").select("id, full_name").in("id", offerApps.map((row) => row.customer_id)) : { data: [] as { id: string; full_name: string }[] };
  const offerContext = (saleId: string) => {
    const sale = (offerSales ?? []).find((row) => row.id === saleId);
    const app = (offerApps ?? []).find((row) => row.id === sale?.application_id);
    return { applicationId: sale?.application_id ?? null, protocol: app?.protocol ?? "", name: (offerCustomers ?? []).find((row) => row.id === app?.customer_id)?.full_name ?? "Cliente" };
  };
  const rows = (data ?? []) as Row[];
  const reasonFilter = isCollectionReason(params.razao) ? params.razao : "";
  const contactFilter = params.recorte === "contatadas" || params.recorte === "sem-contato" ? params.recorte : "";
  const contacted = (row: Row) => Boolean(row.last_contact_at && new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(row.last_contact_at)) === today);
  const rawQuery = queryText(params.q);
  const query = rawQuery.toLocaleLowerCase("pt-BR");
  const stores = [...new Set(rows.map((row) => row.store_name))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const storeFilter = stores.includes(params.loja ?? "") ? params.loja! : "";
  const scoped = rows.filter((row) => (!storeFilter || row.store_name === storeFilter) && (!query || [row.customer_name, row.store_name].some((value) => value.toLocaleLowerCase("pt-BR").includes(query))));
  const visible = scoped.filter((row) => (!reasonFilter || collectionReason(row, today) === reasonFilter) && (!contactFilter || contacted(row) === (contactFilter === "contatadas")));
  const visibleIds = visible.slice(0, 200).map((row) => row.sale_id);
  const [installmentResult, { data: rateRows }] = await Promise.all([
    visibleIds.length ? client.from("installments").select("id, sale_id, installment_number, due_on, amount_cents, boleto_url, digitable_line").in("sale_id", visibleIds).not("status", "in", "(paid,cancelled)").is("agreement_id", null).lt("due_on", today).order("due_on") : { data: [] as Installment[], error: null },
    selectByIds<{ id: string; late_fee_bps: number | null; late_interest_monthly_bps: number | null }>(client, "sales", "id, late_fee_bps, late_interest_monthly_bps", visibleIds),
  ]);
  const saleRates = new Map(rateRows.map((row) => [row.id, row]));
  const updatedAmount = (item: Installment) => Number(item.amount_cents) + lateChargesCents(Number(item.amount_cents), item.due_on, today, readCollectionPolicy(policyRow, saleRates.get(item.sale_id) ?? null));
  const bySale = new Map<string, Installment[]>();
  for (const item of (installmentResult.data ?? []) as Installment[]) bySale.set(item.sale_id, [...(bySale.get(item.sale_id) ?? []), item]);
  const installmentsComplete = !installmentResult.error && visible.every((row) => saleRates.has(row.sale_id) && (bySale.get(row.sale_id)?.length ?? 0) === Number(row.overdue_count));
  const whatsappState = await getAnyConnectionState();
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
  const returnTo = rawQuery ? `/operador/cobranca-hoje?q=${encodeURIComponent(rawQuery)}` : "/operador/cobranca-hoje";
  const total = visible.reduce((sum, row) => sum + Number(row.overdue_cents), 0);
  const href = (path: string) => `${path}${rawQuery ? `?q=${encodeURIComponent(rawQuery)}` : ""}`;

  return <OperatorCollectionFeedback>
    <div className="screen-head"><div className="titles"><h1>Cobrança</h1><div className="lede">Quem contatar agora, quem está atrasado ou em acordo, e todas as parcelas — numa tela só, com a conversa no painel ao lado.</div></div><details className="op-menu"><summary className="btn btn-sm">Mais <Icon name="chevD" size={13} /></summary><div className="menu"><form action={sendCollectionToAll}><input type="hidden" name="return_to" value={returnTo} /><button type="submit" name="channel" value="whatsapp"><Icon name="chat" size={14} />Enviar cobrança em lote</button></form><Link href="/operador/financeiro"><Icon name="wallet" size={14} />Financeiro</Link>{offers.length > 0 && <><div className="menu-sep" /><span className="menu-label">Pedidos de acordo</span>{offers.map((offer) => { const info = offerContext(offer.sale_id); return <div key={offer.id}><form action={confirmAgreementProposal}><input type="hidden" name="id" value={offer.id} /><input type="hidden" name="back" value="/operador/cobranca-hoje" /><button type="submit"><Icon name="handshake" size={14} />Criar acordo · {info.name}</button></form><form action={withdrawAgreementProposal}><input type="hidden" name="id" value={offer.id} /><input type="hidden" name="return_to" value={returnTo} /><input type="hidden" name="reason" value="Pedido recusado pelo operador" /><button type="submit">Recusar pedido</button></form></div>; })}</>}</div></details></div>
    <div className="metrics"><div className="metric"><div className="m-label">Para contatar hoje</div><div className="m-value">{error ? "—" : `${visible.length} clientes`}</div><div className="m-note">vencendo hoje ou atrasados sem contato</div></div><div className="metric risk"><div className="m-label">Em atraso</div><div className="m-value">{error ? "—" : formatCents(total)}</div><div className="m-note">{scoped.length} clientes em atraso na amostra</div></div><div className="metric"><div className="m-label">Em acordo</div><div className="m-value">—</div><div className="m-note">indisponível nesta fila</div></div><div className="metric"><div className="m-label">Perdas registradas</div><div className="m-value zero">—</div><div className="m-note">indisponível nesta fila</div></div></div>
    <CollectionProtoTable rows={visible} bySale={bySale} today={today} returnTo={returnTo} openId={params.abrir} canSend={canSend} whatsappOpen={whatsappState === "open"} emailReady={emailReady} updatedAmount={updatedAmount} reasonLabel={(row) => COLLECTION_REASONS[collectionReason(row, today)] ?? "Em cobrança"} tabs={[{ href: href("/operador/cobranca-hoje"), label: "Hoje", count: rows.length, active: true }, { href: href("/operador/vencidas"), label: "Atrasados e acordos", count: scoped.length }, { href: href("/operador/cobrancas"), label: "Todas as parcelas", count: rows.length }, { href: href("/operador/cobranca-hoje?aba=perdas"), label: "Perdas", count: 0 }]} searchValue={rawQuery} />
    {visible.length > 0 && <div className="bulk-bar" hidden><span className="bulk-count">Linhas selecionadas</span><form action={sendCollectionToAll}><input type="hidden" name="return_to" value={returnTo} /><button className="btn btn-sm btn-primary" type="submit" name="channel" value="whatsapp"><Icon name="send" size={14} />Enviar cobrança às selecionadas</button></form><button className="btn btn-sm btn-orange" type="button"><Icon name="star" size={14} />Priorizar para hoje</button></div>}
    {!installmentsComplete && !error && <p className="small muted" role="status">Valores atualizados indisponíveis até a conferência de todas as parcelas.</p>}
    {error && <div className="card"><div className="empty"><h3>Não foi possível montar a fila de cobrança</h3><p>Atualize a página para tentar novamente.</p></div></div>}
    {offerCount != null && offerCount > 0 && <span className="screen-reader-only">{offerCount} pedido(s) de acordo aguardam decisão.</span>}
  </OperatorCollectionFeedback>;
}
