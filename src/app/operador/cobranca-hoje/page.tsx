import Link from "next/link";
import { Handshake, Mail, MessageCircle, PhoneCall, Search, Send } from "lucide-react";
import { sendCollectionNow, sendCollectionToAll } from "@/app/actions/collection-send";
import { confirmAgreementProposal } from "@/app/actions/wave2";
import { withdrawAgreementProposal } from "@/app/actions/operator-edits";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { CollectionContactForm } from "@/components/billing/collection-contact";
import { CollectionContactFeedback } from "@/components/operator/collection-contact-form";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { getConnectionState, getEvolutionConfig } from "@/lib/whatsapp/evolution";
import { lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { COLLECTION_REASONS, collectionReason, isCollectionReason } from "@/lib/operator/finance-view";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { queryText } from "@/lib/ui/search-params.mjs";
import { formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import "./cobranca-hoje.css";

type Row = { sale_id: string; application_id: string; store_name: string; customer_name: string; phone: string; overdue_cents: number; overdue_count: number; max_days_late: number; last_contact_at: string | null; promised_on: string | null; broken_promise: boolean; priority: number };
type Installment = { id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; boleto_url: string | null; digitable_line: string | null };
type OfferRequest = { id: string; sale_id: string; installment_count: number; part_cents: number; total_cents: number; first_due_on: string; created_at: string; installment_ids: string[] };

const RANGES = [[1, 15, "1 a 15 dias"], [16, 30, "16 a 30 dias"], [31, 60, "31 a 60 dias"], [61, 90, "61 a 90 dias"], [91, Infinity, "mais de 90 dias"]] as const;

/** Who to contact first today, with one-click collection by WhatsApp/e-mail and manual write-offs. */
export default async function CollectionTodayPage({ searchParams }: { searchParams: Promise<{ cobranca?: string; via?: string; motivo?: string; enviadas?: string; total?: string; baixa?: string; erro?: string; acordo?: string; proposta?: string; contato?: string; razao?: string; loja?: string; q?: string }> }) {
  const { client, membership } = await requireOperator();
  const canSend = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const [{ data, error }, { data: policyRow }, { data: offerRows }] = await Promise.all([
    client.rpc("collection_queue_today"),
    client.from("platform_settings").select("late_fee_bps, late_interest_monthly_bps").eq("singleton", true).maybeSingle(),
    // Agreement offers the customer asked for in the app: terms already filled in, waiting for a person to confirm.
    client.from("agreement_proposals").select("id, sale_id, installment_count, part_cents, total_cents, first_due_on, created_at, installment_ids").eq("origin", "customer").eq("status", "accepted").order("created_at").limit(50),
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
  const policy = readCollectionPolicy(policyRow);
  const reasonFilter = isCollectionReason(params.razao) ? params.razao : "";
  const rawQuery = queryText(params.q);
  const query = rawQuery.toLocaleLowerCase("pt-BR");
  const stores = [...new Set(rows.map((row) => row.store_name))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const storeFilter = stores.includes(params.loja ?? "") ? params.loja! : "";
  const visible = rows.filter((row) => (!reasonFilter || collectionReason(row, today) === reasonFilter) && (!storeFilter || row.store_name === storeFilter)
    && (!query || [row.customer_name, row.store_name].some((value) => value.toLocaleLowerCase("pt-BR").includes(query))));
  const { data: installmentRows } = visible.length
    ? await client.from("installments").select("id, sale_id, installment_number, due_on, amount_cents, boleto_url, digitable_line").in("sale_id", visible.slice(0, 200).map((row) => row.sale_id)).not("status", "in", "(paid,cancelled)").is("agreement_id", null).lt("due_on", today).order("due_on")
    : { data: [] as Installment[] };
  const bySale = new Map<string, Installment[]>();
  for (const item of (installmentRows ?? []) as Installment[]) bySale.set(item.sale_id, [...(bySale.get(item.sale_id) ?? []), item]);
  const total = rows.reduce((sum, row) => sum + Number(row.overdue_cents), 0);
  const broken = rows.filter((row) => row.broken_promise).length;
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const contactedToday = rows.filter((row) => row.last_contact_at && dayOf(row.last_contact_at) === today).length;
  const reasonCount = (key: string) => rows.filter((row) => collectionReason(row, today) === key).length;
  const ranges = RANGES.map(([from, to, label]) => {
    const inRange = rows.filter((row) => Number(row.max_days_late) >= from && Number(row.max_days_late) <= to);
    return { label, count: inRange.length, cents: inRange.reduce((sum, row) => sum + Number(row.overdue_cents), 0) };
  });
  const rangeMax = Math.max(1, ...ranges.map((range) => range.count));
  const reasonMax = Math.max(1, ...Object.keys(COLLECTION_REASONS).map(reasonCount));
  const whatsapp = getEvolutionConfig();
  const whatsappState = whatsapp ? await getConnectionState(whatsapp).catch(() => "unknown") : "off";
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
  const hrefFor = (extra: Record<string, string>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ razao: reasonFilter, loja: storeFilter, q: rawQuery, ...extra })) if (value) search.set(key, value);
    const value = search.toString();
    return value ? `/operador/cobranca-hoje?${value}` : "/operador/cobranca-hoje";
  };
  const filtered = Boolean(reasonFilter || storeFilter || rawQuery);
  const pct = rows.length ? Math.round(contactedToday / rows.length * 100) : 0;

  return <div className="page-content ob-page ch-page"><CollectionContactFeedback>
    <header className="ob-hello">
      <div><p>Na ordem de prioridade: promessas quebradas, promessas para hoje, sem contato recente e maior atraso. Quem tem promessa futura ou acordo ativo fica de fora.</p><h1>Cobrança de hoje</h1></div>
      <div className="ob-acts"><Link className="ob-btn" href="/operador/vencidas">Todas as vencidas</Link><Link className="ob-btn" href="/operador/cobrancas/lote">Baixas em lote</Link></div>
    </header>
    {params.cobranca === "enviada" && <div className="info-banner" role="status">Cobrança enviada por {params.via}. O contato ficou registrado no histórico.</div>}
    {params.cobranca === "falhou" && <ErrorNote>Não foi enviada: {params.motivo}.</ErrorNote>}
    {params.cobranca === "lote" && <div className="info-banner" role="status">Cobrança enviada para {params.enviadas} de {params.total} cliente(s) sem contato hoje.</div>}
    {params.cobranca === "erro" && <ErrorNote>Escolha WhatsApp e/ou e-mail.</ErrorNote>}
    {params.cobranca === "permissao" && <ErrorNote>Só o financeiro ou um administrador envia cobrança ao cliente.</ErrorNote>}
    {params.baixa && <div className="info-banner" role="status">Baixa registrada. Os lembretes pendentes foram cancelados.</div>}
    {params.contato === "1" && <div className="info-banner" role="status">Contato de cobrança registrado no histórico da venda.</div>}
    {params.erro === "contato" && <ErrorNote>Não foi possível registrar o contato. Em “Prometeu pagar” e “Pediu retorno”, informe uma data entre hoje e 60 dias.</ErrorNote>}
    {params.erro === "baixa" && <ErrorNote>Não foi possível dar baixa. Confira a data (até hoje) e o valor: ele não pode passar da parcela com multa e juros da data.</ErrorNote>}
    {params.acordo && <div className="info-banner" role="status">Acordo criado com os termos pedidos pelo cliente. Os boletos do acordo aparecem na venda.</div>}
    {params.erro === "proposta" && <ErrorNote>Não foi possível criar o acordo: as parcelas mudaram (pagas ou em outro acordo) ou falta permissão do financeiro.</ErrorNote>}
    {params.proposta === "retirada" && <div className="info-banner" role="status">Pedido de acordo recusado. O cliente pode pedir de novo no app.</div>}
    {params.erro === "retirar" && <ErrorNote>Informe o motivo (3 a 300 caracteres) para recusar o pedido.</ErrorNote>}

    <div className="ch-top">
      <section className="ob-card ob-dark ch-board" aria-label="Painel de embarque">
        <div className="ob-head"><div><h2>A recuperar na lista de hoje</h2><p>{rows.length} cliente(s) para contatar · {offers.length} pedido(s) de acordo</p></div></div>
        <div className="ch-board-body">
          <div><strong className="ob-big"><CountUp value={total} format="brl" /></strong>
            <dl className="ch-facts"><div className={broken ? "is-hot" : undefined}><dt>Promessas quebradas</dt><dd>{broken}</dd></div><div><dt>Sem contato</dt><dd>{reasonCount("nunca")}</dd></div><div><dt>Pedidos de acordo</dt><dd>{offers.length}</dd></div></dl></div>
          <div className="ch-ring"><div className="ob-ring" style={{ ["--v" as string]: pct }} role="img" aria-label={`${contactedToday} de ${rows.length} clientes contatados hoje`}><span>{contactedToday}/{rows.length}<small>contatados</small></span></div></div>
        </div>
        <dl className="ch-split" aria-label="Valor por faixa de atraso">{ranges.map((range) => <div key={range.label}><dt>{range.label}</dt><dd>{formatCents(range.cents)}</dd></div>)}</dl>
        <ul className="ch-channels" aria-label="Canais de cobrança">
          <li className={whatsappState === "open" ? undefined : "is-off"}><i aria-hidden="true" className={whatsappState === "open" ? "om-live" : undefined} />WhatsApp · {whatsappState === "open" ? "conectado" : whatsapp ? "desconectado" : "não configurado"}</li>
          <li className={emailReady ? undefined : "is-off"}><i aria-hidden="true" className={emailReady ? "om-live" : undefined} />E-mail · {emailReady ? "pronto" : "não configurado"}</li>
        </ul>
        {whatsappState !== "open" && <p className="ob-quiet">Sem WhatsApp, use e-mail ou “Abrir conversa” no seu celular.</p>}
      </section>
      <div className="ch-side">
      <section className="ob-card"><div className="ob-head"><div><h2>Por que estão na lista</h2><p>Toque para filtrar</p></div></div>
        <ul className="ob-bars">{(Object.entries(COLLECTION_REASONS) as [keyof typeof COLLECTION_REASONS, string][]).map(([key, label]) => <li key={key}><Link href={hrefFor({ razao: reasonFilter === key ? "" : key })} aria-current={reasonFilter === key ? "page" : undefined}><span>{label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${reasonCount(key) / reasonMax * 100}%` }} /></span><b>{reasonCount(key)}</b></Link></li>)}</ul>
      </section>
      <section className="ob-card"><div className="ob-head"><div><h2>Faixas de atraso</h2><p>Maior atraso de cada cliente</p></div></div>
        <ul className="ob-bars">{ranges.map((range) => <li key={range.label}><div title={formatCents(range.cents)}><span>{range.label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${range.count / rangeMax * 100}%` }} /></span><b>{range.count}</b></div></li>)}</ul>
      </section></div>
    </div>

    {offers.length > 0 && <section className="ob-card ch-offers" id="pedidos-acordo" aria-label="Pedidos de acordo do app">
      <div className="ob-head"><div><h2><Handshake size={15} className="mr-1 inline" aria-hidden="true" />Pedidos de acordo pelo app ({offers.length})</h2><p>O cliente escolheu uma oferta pronta (regras em Configurações). Confira e crie o acordo; a decisão é sua.</p></div></div>
      <ul className="ch-offer-list">{offers.map((offer) => {
        const info = offerContext(offer.sale_id);
        return <li key={offer.id}>
          <div>
            {info.applicationId ? <Link className="row-title" href={`/operador/solicitacoes/${info.applicationId}#acordo`}>{info.name}</Link> : <strong>{info.name}</strong>}
            <small>{info.protocol} · {offer.installment_ids.length} parcela(s) vencida(s) · {offer.installment_count}x de até {formatCents(Number(offer.part_cents))} · total {formatCents(Number(offer.total_cents))} · 1º vencimento {formatDay(offer.first_due_on)} · pedido {formatDateTime(offer.created_at)}</small>
          </div>
          {canSend && <div className="ob-acts">
            <form action={confirmAgreementProposal}><input type="hidden" name="id" value={offer.id} /><input type="hidden" name="back" value="/operador/cobranca-hoje" /><button className="ob-btn is-dark" type="submit">Criar o acordo</button></form>
            <form action={withdrawAgreementProposal} className="ch-refuse"><input type="hidden" name="id" value={offer.id} /><input type="hidden" name="return_to" value="/operador/cobranca-hoje" /><input name="reason" required minLength={3} maxLength={300} placeholder="Motivo da recusa" aria-label="Motivo da recusa" /><button className="ob-btn" type="submit">Recusar</button></form>
          </div>}
        </li>;
      })}</ul>
    </section>}

    <section className="ob-card ch-list-card" aria-labelledby="ch-list-title">
      <div className="ob-head"><div><h2 id="ch-list-title">Quem contatar agora</h2><p>{filtered ? `${visible.length} de ${rows.length} cliente(s) neste filtro` : `${rows.length} cliente(s) na ordem de prioridade`}</p></div>
        {rows.length > 0 && canSend && <form action={sendCollectionToAll} className="ch-bulk">
          <fieldset><legend className="screen-reader-only">Canais do envio em massa</legend>
            <label><input type="checkbox" name="channel" value="whatsapp" defaultChecked /> WhatsApp</label>
            <label><input type="checkbox" name="channel" value="email" defaultChecked /> E-mail</label>
            <label><input type="checkbox" required /> Confirmo o envio para até {Math.min(40, rows.length)} cliente(s)</label></fieldset>
          <button className="ob-btn is-dark" type="submit"><Send size={14} aria-hidden="true" /> Cobrar quem não foi contatado hoje</button>
        </form>}
      </div>
      <form method="get" className="ch-filters" role="search">
        {reasonFilter && <input type="hidden" name="razao" value={reasonFilter} />}
        <div className="ob-search"><Search size={16} aria-hidden="true" /><label className="screen-reader-only" htmlFor="ch-q">Buscar cliente ou loja</label><input id="ch-q" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente ou loja" /><button className="ob-chip" type="submit">Buscar</button></div>
        <label className="ch-store">Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas</option>{stores.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
        {filtered && <Link className="ob-chip" href="/operador/cobranca-hoje">Limpar filtros</Link>}
      </form>
      {error && <ErrorNote retry>Não foi possível montar a fila de cobrança.</ErrorNote>}
      {!error && rows.length === 0 && <div className="ch-empty"><PhoneCall size={28} aria-hidden="true" /><strong>Ninguém para cobrar hoje</strong><span>Quem tem promessa futura ou acordo ativo fica fora desta lista. Quando uma parcela vencer sem promessa, o cliente aparece aqui com os botões de cobrança.</span><Link className="ob-btn is-dark" href="/operador/vencidas">Ver todas as vencidas</Link></div>}
      {!error && rows.length > 0 && visible.length === 0 && <div className="ch-empty"><Search size={28} aria-hidden="true" /><strong>Nenhum cliente neste filtro</strong><span>Mude a busca, a loja ou o motivo para ver os outros clientes da lista.</span><Link className="ob-btn is-dark" href="/operador/cobranca-hoje">Limpar filtros</Link></div>}
      <ol className="ch-list">{visible.map((row, index) => {
        const phone = row.phone.replace(/\D/g, "");
        const items = bySale.get(row.sale_id) ?? [];
        const reason = collectionReason(row, today);
        const text = `Olá, ${row.customer_name.split(" ")[0]}! Aqui é da CredMaisPay, sobre o crediário da ${row.store_name}. Consta ${Number(row.overdue_count)} parcela(s) em aberto, no total de ${formatCents(Number(row.overdue_cents))}. Podemos ajudar a regularizar?`;
        return <li key={row.sale_id} className={`ch-row${row.broken_promise ? " is-urgent" : ""}`}>
          <span className="ch-rank" aria-label={`Posição ${index + 1}`}>{index + 1}</span>
          <div className="ch-main">
            <Link className="row-title" href={`/operador/solicitacoes/${row.application_id}`}>{row.customer_name}</Link>
            <small>{row.store_name} · {Number(row.overdue_count)} parcela(s) · {row.max_days_late} dia(s) de atraso</small>
            <small>{row.broken_promise && row.promised_on ? `Promessa não cumprida (${formatDay(row.promised_on)})` : row.promised_on ? `Promessa para ${formatDay(row.promised_on)}` : row.last_contact_at ? `Último contato ${formatDateTime(row.last_contact_at)}` : "Nunca contatado"}</small>
          </div>
          <div className="ch-money"><strong>{formatCents(Number(row.overdue_cents))}</strong><span className={`ch-tag is-${reason}`}>{COLLECTION_REASONS[reason]}</span></div>
          <div className="ch-acts">
            {canSend && <form action={sendCollectionNow} className="ch-send">
              <input type="hidden" name="sale_id" value={row.sale_id} />
              <input type="hidden" name="return_to" value="/operador/cobranca-hoje" />
              <button className="ob-btn is-dark" type="submit" name="channel" value="whatsapp" title="Envia pelo WhatsApp da CredMaisPay"><MessageCircle size={14} aria-hidden="true" /> Cobrar no WhatsApp</button>
              <button className="ob-btn" type="submit" name="channel" value="email"><Mail size={14} aria-hidden="true" /> E-mail</button>
            </form>}
            {phone.length >= 10 && <a className="ob-btn" href={`https://wa.me/55${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Abrir conversa</a>}
            {phone.length >= 10 && <a className="ob-btn" href={`tel:+55${phone}`}><PhoneCall size={14} aria-hidden="true" /> Ligar</a>}
          </div>
          {canSend && <div className="ch-contact"><CollectionContactForm compact saleId={row.sale_id} installmentId={items[0]?.id} returnTo="/operador/cobranca-hoje" today={today} /></div>}
          <details className="ch-details">
            <summary className="disclosure-button">Parcelas, baixa manual e acordo</summary>
            <ul className="ch-installments">{items.map((item) => {
              const updated = Number(item.amount_cents) + lateChargesCents(Number(item.amount_cents), item.due_on, today, policy);
              return <li key={item.id}>
                <span><strong>Parcela {item.installment_number}</strong> · venceu {formatDay(item.due_on)} · {formatCents(Number(item.amount_cents))} (hoje {formatCents(updated)}){item.boleto_url ? <> · <a className="table-link" href={item.boleto_url} target="_blank" rel="noreferrer">2ª via do boleto</a></> : " · sem boleto"}</span>
                {canSend && <ManualPaymentForm kind="installment" id={item.id} returnTo="/operador/cobranca-hoje" today={today} updatedCents={updated} />}
              </li>;
            })}</ul>
            <div className="ob-acts">
              <Link className="ob-btn" href={`/operador/solicitacoes/${row.application_id}#acordo`}><Handshake size={14} aria-hidden="true" /> Fazer acordo</Link>
              <a className="ob-btn" href={`/operador/cobranca/carta?venda=${row.sale_id}`}>Carta de cobrança (PDF)</a>
              <a className="ob-btn" href={`/operador/cobranca/carta?venda=${row.sale_id}&tipo=notificacao`}>Notificação extrajudicial (PDF)</a>
            </div>
          </details>
        </li>;
      })}</ol>
      {rows.length > 0 && <p className="ob-quiet">A mensagem leva as parcelas, o valor atualizado e os boletos. Cada envio fica no histórico de cobrança.</p>}
    </section>
  </CollectionContactFeedback></div>;
}
