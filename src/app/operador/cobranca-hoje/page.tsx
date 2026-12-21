import Link from "next/link";
import { CalendarX, Handshake, Mail, MessageCircle, PhoneCall, RefreshCw, Wallet } from "lucide-react";
import { sendCollectionNow, sendCollectionToAll } from "@/app/actions/collection-send";
import { confirmAgreementProposal } from "@/app/actions/wave2";
import { withdrawAgreementProposal } from "@/app/actions/operator-edits";
import { AdminAlert, AdminBadge, AdminEmpty, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable, AdminTool, AdminToolbar, AdminToolSeparator, AdminWorkspace } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { getAnyConnectionState, getEvolutionApiConfig } from "@/lib/whatsapp/evolution";
import { lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { COLLECTION_REASONS, collectionReason, isCollectionReason } from "@/lib/operator/finance-view";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { queryText } from "@/lib/ui/search-params.mjs";
import { formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { OperatorCollectionContact, OperatorCollectionFeedback, OperatorManualPayment } from "./operator-collection-interactions";
import { CollectionProtoTable } from "@/components/op/collection-proto";
import "./operator-collection-today.css";

type Row = { sale_id: string; application_id: string; store_name: string; customer_name: string; phone: string; overdue_cents: number; overdue_count: number; max_days_late: number; last_contact_at: string | null; promised_on: string | null; broken_promise: boolean; priority: number };
type Installment = { id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; boleto_url: string | null; digitable_line: string | null };
type OfferRequest = { id: string; sale_id: string; installment_count: number; part_cents: number; total_cents: number; first_due_on: string; created_at: string; installment_ids: string[] };

const CONTACT_CHANNELS = { phone: "Ligação", whatsapp: "WhatsApp", email: "E-mail", sms: "SMS", in_person: "Presencial", other: "Outro" };
const CONTACT_OUTCOMES = { no_answer: "Não atendeu", promised: "Prometeu pagar", callback: "Pediu retorno", refused: "Recusou pagar", wrong_contact: "Contato errado", paid_reported: "Diz que já pagou", other: "Outro" };
const RANGES = [[1, 15, "1 a 15 dias"], [16, 30, "16 a 30 dias"], [31, 60, "31 a 60 dias"], [61, 90, "61 a 90 dias"], [91, Infinity, "mais de 90 dias"]] as const;

/** Who to contact first today, with one-click collection by WhatsApp/e-mail and manual write-offs. */
export default async function CollectionTodayPage({ searchParams }: { searchParams: Promise<{ cobranca?: string; via?: string; motivo?: string; enviadas?: string; total?: string; baixa?: string; erro?: string; acordo?: string; proposta?: string; contato?: string; razao?: string; loja?: string; q?: string; recorte?: string; abrir?: string }> }) {
  const { client, membership } = await requireOperator();
  const canSend = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const [{ data, error }, { data: policyRow, error: policyError }, { data: offerRows, count: offerCount, error: offersError }, { data: realized, error: realizedError }, { data: dueSoonPage }] = await Promise.all([
    client.rpc("collection_queue_today"),
    client.rpc("collection_policy_calendar"),
    // Agreement offers the customer asked for in the app: terms already filled in, waiting for a person to confirm.
    client.from("agreement_proposals").select("id, sale_id, installment_count, part_cents, total_cents, first_due_on, created_at, installment_ids", { count: "exact" }).eq("origin", "customer").eq("status", "accepted").order("created_at").order("id").limit(50),
    client.rpc("financial_report", { p_from: today, p_to: today }).maybeSingle<{ installments_received_cents: number; entries_received_cents: number }>(),
    // Preventive collection: what falls due in the next seven days, before it becomes overdue.
    client.rpc("operator_billing_installment_page", { p_today: today, p_store_id: null, p_day: null, p_filter: "semana", p_query: "", p_page: 1 })
  ]);
  const dueSoonRows = ((dueSoonPage?.rows ?? []) as { id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number }[]);
  const dueSoon = dueSoonRows.slice(0, 10);
  const dueSoonTotal = Number(dueSoonPage?.total ?? dueSoonRows.length);
  const dueSoonSales = await loadSaleContexts(client, dueSoon.map((item) => item.sale_id));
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
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const contacted = (row: Row) => Boolean(row.last_contact_at && dayOf(row.last_contact_at) === today);
  const rawQuery = queryText(params.q);
  const query = rawQuery.toLocaleLowerCase("pt-BR");
  const stores = [...new Set(rows.map((row) => row.store_name))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const storeFilter = stores.includes(params.loja ?? "") ? params.loja! : "";
  const scoped = rows.filter((row) => (!storeFilter || row.store_name === storeFilter) && (!query || [row.customer_name, row.store_name].some((value) => value.toLocaleLowerCase("pt-BR").includes(query))));
  const reasonCount = (key: string) => scoped.filter((row) => collectionReason(row, today) === key).length;
  const visible = scoped.filter((row) => (!reasonFilter || collectionReason(row, today) === reasonFilter) && (!contactFilter || contacted(row) === (contactFilter === "contatadas")));
  const visibleIds = visible.slice(0, 200).map(row => row.sale_id);
  const [installmentResult, { data: rateRows }] = await Promise.all([
    visibleIds.length
      ? client.from("installments").select("id, sale_id, installment_number, due_on, amount_cents, boleto_url, digitable_line").in("sale_id", visibleIds).not("status", "in", "(paid,cancelled)").is("agreement_id", null).lt("due_on", today).order("due_on")
      : { data: [] as Installment[], error: null },
    selectByIds<{ id: string; late_fee_bps: number | null; late_interest_monthly_bps: number | null }>(
      client, "sales", "id, late_fee_bps, late_interest_monthly_bps", visibleIds,
    ),
  ]);
  const saleRates = new Map(rateRows.map(row => [row.id, row]));
  const updatedAmount = (item: Installment) => Number(item.amount_cents) +
    lateChargesCents(Number(item.amount_cents), item.due_on, today, readCollectionPolicy(policyRow, saleRates.get(item.sale_id) ?? null));
  const bySale = new Map<string, Installment[]>();
  for (const item of (installmentResult.data ?? []) as Installment[]) bySale.set(item.sale_id, [...(bySale.get(item.sale_id) ?? []), item]);
  const total = visible.reduce((sum, row) => sum + Number(row.overdue_cents), 0);
  const broken = scoped.filter((row) => row.broken_promise).length;
  const contactedToday = scoped.filter(contacted).length;
  const installmentsComplete = !installmentResult.error && visible.every((row) => saleRates.has(row.sale_id) && (bySale.get(row.sale_id)?.length ?? 0) === Number(row.overdue_count));
  const updatedTotal = policyError || !policyRow || !installmentsComplete ? null : [...bySale.values()].flat().reduce((sum, item) => sum + updatedAmount(item), 0);
  const realizedToday = realizedError || !realized ? null : Number(realized.installments_received_cents) + Number(realized.entries_received_cents);
  const ranges = RANGES.map(([from, to, label]) => {
    const inRange = rows.filter((row) => Number(row.max_days_late) >= from && Number(row.max_days_late) <= to);
    return { label, count: inRange.length, cents: inRange.reduce((sum, row) => sum + Number(row.overdue_cents), 0) };
  });
  const whatsapp = getEvolutionApiConfig();
  const whatsappState = await getAnyConnectionState();
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
  const hrefFor = (extra: Record<string, string>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ razao: reasonFilter, recorte: contactFilter, loja: storeFilter, q: rawQuery, ...extra })) if (value) search.set(key, value);
    const value = search.toString().replaceAll("+", "%20");
    return value ? `/operador/cobranca-hoje?${value}` : "/operador/cobranca-hoje";
  };
  const returnTo = hrefFor({});
  const filtered = Boolean(reasonFilter || contactFilter || storeFilter || rawQuery);

  return <AdminScreen>
    <OperatorCollectionFeedback>
      <div className="screen-head"><AdminToolbar eyebrow="Carteira › Cobrança" title="Cobrança de hoje" subtitle={error ? "Fila indisponível" : `${visible.length} venda(s) na fila · ${contactedToday} contatada(s) hoje`}>
        <AdminTool primary icon={<Handshake />} label={`Pedidos de acordo (${offerCount ?? offers.length})`} disabled={offers.length === 0} href="#pedidos-acordo" />
        <AdminTool icon={<CalendarX />} label="Todas as vencidas" href="/operador/vencidas" />
        <AdminToolSeparator />
        <AdminTool icon={<Wallet />} label="Financeiro" href="/operador/financeiro" />
        <AdminTool icon={<RefreshCw />} label="Atualizar" href={hrefFor({})} />
      </AdminToolbar></div>
      {params.cobranca === "enviada" && <AdminAlert tone="success">Cobrança enviada por {params.via}. O contato ficou registrado no histórico.</AdminAlert>}
      {params.cobranca === "falhou" && <AdminAlert tone="danger">Não foi enviada: {params.motivo}.</AdminAlert>}
      {params.cobranca === "lote" && <AdminAlert tone="success">Cobrança enviada para {params.enviadas} de {params.total} cliente(s) sem contato hoje.</AdminAlert>}
      {params.cobranca === "erro" && <AdminAlert tone="danger">Escolha WhatsApp e/ou e-mail.</AdminAlert>}
      {params.cobranca === "permissao" && <AdminAlert tone="danger">Só o financeiro ou um administrador envia cobrança ao cliente.</AdminAlert>}
      {params.baixa && <AdminAlert tone="success">Baixa registrada. Os lembretes pendentes foram cancelados.</AdminAlert>}
      {params.contato === "1" && <AdminAlert tone="success">Contato de cobrança registrado no histórico da venda.</AdminAlert>}
      {params.erro === "contato" && <AdminAlert tone="danger">Não foi possível registrar o contato. Em “Prometeu pagar” e “Pediu retorno”, informe uma data entre hoje e 60 dias.</AdminAlert>}
      {params.erro === "baixa" && <AdminAlert tone="danger">Não foi possível dar baixa. Confira a data e o valor informado.</AdminAlert>}
      {params.acordo && <AdminAlert tone="success">Acordo criado com os termos pedidos pelo cliente. Os boletos aparecem na venda.</AdminAlert>}
      {params.erro === "proposta" && <AdminAlert tone="danger">Não foi possível criar o acordo: as parcelas mudaram ou falta permissão do financeiro.</AdminAlert>}
      {params.erro === "acordo-cobranca" && <AdminAlert tone="warning">O acordo aguarda a conferência das parcelas e o cancelamento das cobranças anteriores.</AdminAlert>}
      {params.proposta === "retirada" && <AdminAlert tone="success">Pedido de acordo recusado. O cliente pode pedir de novo no app.</AdminAlert>}
      {params.erro === "retirar" && <AdminAlert tone="danger">Informe o motivo (3 a 300 caracteres) para recusar o pedido.</AdminAlert>}
      {offersError && <AdminAlert tone="warning">Não foi possível consultar os pedidos de acordo pelo app.</AdminAlert>}

      <div className="metrics"><AdminMetrics>
        <AdminMetric label="Vendas vencidas" value={error ? "—" : visible.length} hint={`${scoped.length} no recorte atual`} />
        <AdminMetric label="Valor vencido" value={error ? "—" : formatCents(total)} hint="Valor original das parcelas" />
        <AdminMetric label="Promessas quebradas" value={error ? "—" : broken} hint="Na busca e loja selecionadas" />
        <AdminMetric label="Contatadas hoje" value={error ? "—" : contactedToday} hint={`De ${scoped.length} vendas`} />
        <AdminMetric label="Recebido hoje" value={realizedToday === null ? "—" : formatCents(realizedToday)} hint="Todas as lojas" />
        <AdminMetric label="Atualizado com encargos" value={error || updatedTotal === null ? "—" : formatCents(updatedTotal)} hint={installmentsComplete ? "Parcelas conferidas" : "Consulta incompleta"} />
      </AdminMetrics></div>

      <CollectionProtoTable rows={visible} bySale={bySale} today={today} returnTo={returnTo} openId={params.abrir} canSend={canSend} whatsappOpen={whatsappState === "open"} emailReady={emailReady} updatedAmount={updatedAmount} reasonLabel={(row) => COLLECTION_REASONS[collectionReason(row, today)] ?? "Em cobrança"} tabs={[{ href: "/operador/cobranca-hoje", label: "Hoje", count: rows.length, active: true }, { href: "/operador/vencidas", label: "Atrasados e acordos" }, { href: "/operador/cobrancas", label: "Todas as parcelas" }]} searchValue={rawQuery} />
      {canSend && <details className="card card-pad"><summary className="section-title">Revisar envio em lote</summary><form action={sendCollectionToAll}><input type="hidden" name="return_to" value={returnTo} /><p className="muted small">Até 40 vendas sem contato hoje entram no lote.</p><fieldset><legend>Canais</legend><label><input type="checkbox" name="channel" value="whatsapp" defaultChecked={whatsappState === "open"} /> WhatsApp</label><label><input type="checkbox" name="channel" value="email" defaultChecked={emailReady} /> E-mail</label></fieldset><label className="small"><input type="checkbox" required /> Conferi os canais e o alcance</label><AdminSubmit className="btn btn-primary" pendingLabel="Enviando cobranças...">Confirmar envio</AdminSubmit></form></details>}
      <div style={{ display: "none" }}><AdminWorkspace filters={<AdminPanel title="Filtros">
        <form action="/operador/cobranca-hoje" method="get" className="a2-filter-box a2-collection-filters"><input type="hidden" name="razao" value={reasonFilter} /><label className="a2-field"><span>Cliente ou loja</span><input name="q" defaultValue={rawQuery} maxLength={100} placeholder="Buscar na fila" /></label><label className="a2-field"><span>Loja</span><select name="loja" defaultValue={storeFilter}><option value="">Todas as lojas</option>{stores.map((name) => <option key={name} value={name}>{name}</option>)}</select></label><label className="a2-field"><span>Contato</span><select name="recorte" defaultValue={contactFilter}><option value="">Todos</option><option value="contatadas">Contatadas hoje</option><option value="sem-contato">Sem contato hoje</option></select></label><button className="a2-button is-primary" type="submit">Aplicar filtros</button>{filtered && <Link className="a2-text-link" href="/operador/cobranca-hoje">Limpar filtros</Link>}</form>
      </AdminPanel>}>
      <AdminPanel title="Quem contatar agora" description={`${filtered ? `${visible.length} de ${rows.length}` : rows.length} vendas na fila prioritária · ${contactedToday} já contatadas hoje.`} actions={!error && rows.length > 0 && canSend && <details className="a2-collection-bulk"><summary className="a2-button">Revisar envio em lote</summary><form action={sendCollectionToAll}><input type="hidden" name="return_to" value={returnTo} /><p>Até 40 vendas sem contato hoje entram no lote.</p><fieldset><legend>Canais</legend><label><input type="checkbox" name="channel" value="whatsapp" defaultChecked={whatsappState === "open"} /> WhatsApp</label><label><input type="checkbox" name="channel" value="email" defaultChecked={emailReady} /> E-mail</label></fieldset><label className="a2-collection-confirm"><input type="checkbox" required /> Conferi os canais e o alcance</label><AdminSubmit className="is-primary" pendingLabel="Enviando cobranças…">Confirmar envio</AdminSubmit></form></details>}>
        <nav className="a2-collection-tabs" aria-label="Motivo da cobrança">{[{ key: "", label: "Todos os motivos", count: rows.length }, ...Object.entries(COLLECTION_REASONS).map(([key, label]) => ({ key, label, count: error ? 0 : reasonCount(key) }))].map((tab) => <Link key={tab.key || "all"} href={hrefFor({ razao: tab.key })} aria-current={reasonFilter === tab.key ? "page" : undefined}>{tab.label}<span>{tab.count}</span></Link>)}</nav>
        {error && <AdminAlert tone="danger">Não foi possível montar a fila de cobrança.</AdminAlert>}
        {!error && !installmentsComplete && <AdminAlert tone="warning">A consulta das parcelas está incompleta. Confira a ficha da venda para confirmar todos os valores.</AdminAlert>}
        {!error && rows.length === 0 && <AdminEmpty title="Ninguém para cobrar hoje" description="Promessas futuras e acordos ativos ficam fora da fila. Quando uma parcela vencer sem promessa, o cliente aparece aqui." action={<Link className="a2-button is-primary" href="/operador/vencidas">Ver todas as vencidas</Link>} />}
        {!error && rows.length > 0 && visible.length === 0 && <AdminEmpty title="Nenhum cliente neste filtro" description="Mude a busca, a loja ou o motivo para ver outros clientes." action={<Link className="a2-button" href="/operador/cobranca-hoje">Limpar filtros</Link>} />}
        <ol className="a2-collection-list">{visible.map((row, index) => {
          const phone = row.phone.replace(/\D/g, "");
          const items = bySale.get(row.sale_id) ?? [];
          const reason = collectionReason(row, today);
          const hasPhone = phone.length >= 10;
          const primaryChannel = canSend && whatsappState === "open" && hasPhone ? "whatsapp" : canSend && emailReady ? "email" : null;
          const text = `Olá, ${row.customer_name.split(" ")[0]}! Aqui é da CredCompras, sobre o crediário da ${row.store_name}. Consta ${Number(row.overdue_count)} parcela(s) em aberto, no total de ${formatCents(Number(row.overdue_cents))}. Podemos ajudar a regularizar?`;
          return <li key={row.sale_id} className={row.broken_promise ? "is-broken-promise" : undefined}>
            <div className="a2-collection-main"><span className="a2-collection-rank">{index + 1}</span><div><Link href={`/operador/solicitacoes/${row.application_id}`}><strong>{row.customer_name}</strong></Link><small>{row.store_name} · {Number(row.overdue_count)} parcela(s) · {row.max_days_late} dia(s) de atraso</small><small>{row.broken_promise && row.promised_on ? `Promessa não cumprida (${formatDay(row.promised_on)})` : row.promised_on ? `Promessa para ${formatDay(row.promised_on)}` : row.last_contact_at ? `Último contato ${formatDateTime(row.last_contact_at)}` : "Nunca contatado"}</small></div><div className="a2-collection-amount"><strong>{formatCents(Number(row.overdue_cents))}</strong><AdminBadge tone={row.broken_promise ? "danger" : "warning"}>{COLLECTION_REASONS[reason]}</AdminBadge></div></div>
            <div className="a2-collection-actions">
              {primaryChannel && <form action={sendCollectionNow}><input type="hidden" name="sale_id" value={row.sale_id} /><input type="hidden" name="return_to" value={returnTo} /><button className="a2-button is-primary" type="submit" name="channel" value={primaryChannel}>{primaryChannel === "whatsapp" ? <><MessageCircle size={14} /> Cobrar no WhatsApp</> : <><Mail size={14} /> Cobrar por e-mail</>}</button></form>}
              {primaryChannel === "whatsapp" && emailReady && <form action={sendCollectionNow}><input type="hidden" name="sale_id" value={row.sale_id} /><input type="hidden" name="return_to" value={returnTo} /><button className="a2-button" type="submit" name="channel" value="email"><Mail size={14} /> Cobrar por e-mail</button></form>}
              {hasPhone && <a className="a2-button" href={`https://wa.me/55${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Abrir conversa</a>}{hasPhone && <a className="a2-button" href={`tel:+55${phone}`}><PhoneCall size={14} /> Ligar</a>}
              {canSend && <OperatorCollectionContact saleId={row.sale_id} installmentId={items[0]?.id} returnTo={returnTo} today={today} channels={CONTACT_CHANNELS} outcomes={CONTACT_OUTCOMES} />}
            </div>
            <details className="a2-collection-details"><summary>Parcelas e opções de pagamento ({items.length})</summary><ul>{items.map((item) => { const updated = updatedAmount(item); return <li key={item.id}><div><strong>Parcela {item.installment_number}</strong><small>Venceu {formatDay(item.due_on)} · {formatCents(Number(item.amount_cents))} · atualizado {formatCents(updated)} · {item.boleto_url ? <a href={item.boleto_url} target="_blank" rel="noreferrer">2ª via do boleto</a> : "sem boleto"}</small></div>{canSend && <OperatorManualPayment id={item.id} returnTo={returnTo} today={today} updatedCents={updated} />}</li>; })}</ul><div className="a2-collection-doc-links"><Link className="a2-button" href={`/operador/solicitacoes/${row.application_id}#acordo`}><Handshake size={14} /> Fazer acordo</Link>{canSend && <><a className="a2-button" href={`/operador/cobranca/carta?venda=${row.sale_id}`}>Carta de cobrança (PDF)</a><a className="a2-button" href={`/operador/cobranca/carta?venda=${row.sale_id}&tipo=notificacao`}>Notificação extrajudicial (PDF)</a></>}</div></details>
          </li>;
        })}</ol>
        {rows.length > 0 && <p className="a2-helptext">A mensagem inclui parcelas, valor atualizado e boletos. Cada envio fica no histórico de cobrança.</p>}
      </AdminPanel>
      </AdminWorkspace></div>

      {offers.length > 0 && <div id="pedidos-acordo"><AdminPanel title="Pedidos de acordo pelo app" description={offerCount !== null && offerCount > offers.length ? `Mostrando os ${offers.length} pedidos mais antigos de ${offerCount}.` : `${offers.length} pedido(s) aguardam decisão.`} className="a2-collection-offers"><ul>{offers.map((offer) => { const info = offerContext(offer.sale_id); return <li key={offer.id}><div>{info.applicationId ? <Link href={`/operador/solicitacoes/${info.applicationId}#acordo`}><strong>{info.name}</strong></Link> : <strong>{info.name}</strong>}<small>{info.protocol} · {offer.installment_ids.length} vencida(s) · {offer.installment_count}x de até {formatCents(Number(offer.part_cents))} · total {formatCents(Number(offer.total_cents))} · primeira em {formatDay(offer.first_due_on)} · pedido {formatDateTime(offer.created_at)}</small></div>{canSend && <div className="a2-collection-offer-actions"><details><summary className="a2-button is-primary">Conferir e criar acordo</summary><form action={confirmAgreementProposal}><input type="hidden" name="id" value={offer.id} /><input type="hidden" name="back" value="/operador/cobranca-hoje" /><p>Total de <strong>{formatCents(Number(offer.total_cents))}</strong> em {offer.installment_count} parcela(s), primeira em {formatDay(offer.first_due_on)}.</p><label className="a2-collection-confirm"><input type="checkbox" required /> Conferi as condições aceitas pelo cliente no app</label><AdminSubmit className="is-primary" pendingLabel="Criando acordo…">Criar acordo</AdminSubmit></form></details><form action={withdrawAgreementProposal}><input type="hidden" name="id" value={offer.id} /><input type="hidden" name="return_to" value={returnTo} /><label className="a2-field"><span>Motivo da recusa</span><input name="reason" required minLength={3} maxLength={300} /></label><button className="a2-button" type="submit">Recusar</button></form></div>}</li>; })}</ul></AdminPanel></div>}

      {dueSoon.length > 0 && <AdminPanel title="Vencem nos próximos 7 dias" description={`${dueSoonTotal} parcela(s) a vencer: um lembrete antes do vencimento evita o atraso.`} className="card card-pad" actions={<Link className="a2-button" href="/operador/financeiro/recebimentos">Ver todos os recebimentos</Link>}>
        <AdminTable label="Parcelas que vencem nos próximos 7 dias"><thead><tr><th scope="col">Cliente</th><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Valor</th></tr></thead><tbody>{dueSoon.map((item) => { const sale = dueSoonSales.get(item.sale_id); return <tr key={item.id}><td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : "Cliente"}<small>{sale?.protocol ?? ""}</small></td><td>{item.installment_number} / {sale?.installmentCount ?? "—"}</td><td>{formatDay(item.due_on)}</td><td>{formatCents(item.amount_cents)}</td></tr>; })}</tbody></AdminTable>
      </AdminPanel>}
      <div className="a2-collection-secondary"><AdminPanel title="Atraso por período"><AdminTable label="Saldo vencido por faixa de atraso"><thead><tr><th>Faixa</th><th>Vendas</th><th>Saldo original</th></tr></thead><tbody>{ranges.map((range) => <tr key={range.label}><th scope="row">{range.label}</th><td>{range.count}</td><td>{formatCents(range.cents)}</td></tr>)}</tbody></AdminTable></AdminPanel><AdminPanel title="Canais e recebimentos" description="Valores recebidos hoje em todas as lojas."><p>WhatsApp · {whatsappState === "open" ? "conectado" : whatsapp ? "desconectado" : "não configurado"}</p><p>E-mail · {emailReady ? "pronto" : "não configurado"}</p><p>{offersError || offerCount === null ? "Pedidos de acordo: indisponível" : `Pedidos de acordo pelo app: ${offerCount}`}</p><p className="a2-helptext">Promessas futuras e acordos ativos não aparecem na fila. A prioridade considera promessas não cumpridas, promessas de hoje, contato recente e dias de atraso.</p></AdminPanel></div>
    </OperatorCollectionFeedback>
  </AdminScreen>;
}
