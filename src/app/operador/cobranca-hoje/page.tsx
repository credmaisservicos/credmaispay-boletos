import Link from "next/link";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { Handshake, Mail, MessageCircle, PhoneCall, Search, Send } from "lucide-react";
import { sendCollectionNow, sendCollectionToAll } from "@/app/actions/collection-send";
import { confirmAgreementProposal } from "@/app/actions/wave2";
import { withdrawAgreementProposal } from "@/app/actions/operator-edits";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { CollectionContactForm } from "@/components/billing/collection-contact";
import { CollectionContactFeedback } from "@/components/operator/collection-contact-form";
import { ErrorNote } from "@/components/ui";
import { getAnyConnectionState, getEvolutionApiConfig } from "@/lib/whatsapp/evolution";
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
export default async function CollectionTodayPage({ searchParams }: { searchParams: Promise<{ cobranca?: string; via?: string; motivo?: string; enviadas?: string; total?: string; baixa?: string; erro?: string; acordo?: string; proposta?: string; contato?: string; razao?: string; loja?: string; q?: string; recorte?: string }> }) {
  const { client, membership } = await requireOperator();
  const canSend = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const [{ data, error }, { data: policyRow, error: policyError }, { data: offerRows, count: offerCount, error: offersError }, { data: realized, error: realizedError }] = await Promise.all([
    client.rpc("collection_queue_today"),
    client.from("platform_settings").select("late_fee_bps, late_interest_monthly_bps").eq("singleton", true).maybeSingle(),
    // Agreement offers the customer asked for in the app: terms already filled in, waiting for a person to confirm.
    client.from("agreement_proposals").select("id, sale_id, installment_count, part_cents, total_cents, first_due_on, created_at, installment_ids", { count: "exact" }).eq("origin", "customer").eq("status", "accepted").order("created_at").order("id").limit(50),
    client.rpc("financial_report", { p_from: today, p_to: today }).maybeSingle<{ installments_received_cents: number; entries_received_cents: number }>(),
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
  const contactFilter = params.recorte === "contatadas" || params.recorte === "sem-contato" ? params.recorte : "";
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const contacted = (row: Row) => Boolean(row.last_contact_at && dayOf(row.last_contact_at) === today);
  const rawQuery = queryText(params.q);
  const query = rawQuery.toLocaleLowerCase("pt-BR");
  const stores = [...new Set(rows.map((row) => row.store_name))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const storeFilter = stores.includes(params.loja ?? "") ? params.loja! : "";
  const scoped = rows.filter((row) => (!storeFilter || row.store_name === storeFilter) && (!query || [row.customer_name, row.store_name].some((value) => value.toLocaleLowerCase("pt-BR").includes(query))));
  const visible = scoped.filter((row) => (!reasonFilter || collectionReason(row, today) === reasonFilter) && (!contactFilter || contacted(row) === (contactFilter === "contatadas")));
  const installmentResult = visible.length
    ? await client.from("installments").select("id, sale_id, installment_number, due_on, amount_cents, boleto_url, digitable_line").in("sale_id", visible.slice(0, 200).map((row) => row.sale_id)).not("status", "in", "(paid,cancelled)").is("agreement_id", null).lt("due_on", today).order("due_on")
    : { data: [] as Installment[], error: null };
  const bySale = new Map<string, Installment[]>();
  for (const item of (installmentResult.data ?? []) as Installment[]) bySale.set(item.sale_id, [...(bySale.get(item.sale_id) ?? []), item]);
  const total = visible.reduce((sum, row) => sum + Number(row.overdue_cents), 0);
  const broken = scoped.filter((row) => row.broken_promise).length;
  const contactedToday = scoped.filter(contacted).length;
  const installmentsComplete = !installmentResult.error && visible.every((row) => (bySale.get(row.sale_id)?.length ?? 0) === Number(row.overdue_count));
  const updatedTotal = policyError || !policyRow || !installmentsComplete ? null : [...bySale.values()].flat().reduce((sum, item) => sum + Number(item.amount_cents) + lateChargesCents(Number(item.amount_cents), item.due_on, today, policy), 0);
  const realizedToday = realizedError || !realized ? null : Number(realized.installments_received_cents) + Number(realized.entries_received_cents);
  const ranges = RANGES.map(([from, to, label]) => {
    const inRange = rows.filter((row) => Number(row.max_days_late) >= from && Number(row.max_days_late) <= to);
    return { label, count: inRange.length, cents: inRange.reduce((sum, row) => sum + Number(row.overdue_cents), 0) };
  });
  const rangeMax = Math.max(1, ...ranges.map((range) => range.count));
  const whatsapp = getEvolutionApiConfig();
  const whatsappState = await getAnyConnectionState();
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
  const hrefFor = (extra: Record<string, string>) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ razao: reasonFilter, recorte: contactFilter, loja: storeFilter, q: rawQuery, ...extra })) if (value) search.set(key, value);
    const value = search.toString().replaceAll("+", "%20");
    return value ? `/operador/cobranca-hoje?${value}` : "/operador/cobranca-hoje";
  };
  const filtered = Boolean(reasonFilter || contactFilter || storeFilter || rawQuery);
  const returnTo = hrefFor({});

  return <div className="page-content ob-page ch-page"><CollectionContactFeedback>
    <FinanceHeading title="Cobrança de hoje" description="Comece pelas promessas quebradas e pelos clientes com retorno para hoje." backHref="/operador/financeiro">
      <Link className="ob-btn" href="/operador/vencidas">Todas as vencidas</Link>
    </FinanceHeading>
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

    <FinanceSummary label={`Fila prioritária · até 200 vendas · ${storeFilter ? `Nome da loja: ${storeFilter}` : "Todas as lojas"}`} metrics={[
      { label: "Valor original em atraso", value: error ? "Indisponível" : formatCents(total), detail: `${visible.length} venda(s) no recorte atual`, href: "#fila-cobranca" },
      { label: "Atualizado com encargos", value: error || updatedTotal === null ? "Indisponível" : formatCents(updatedTotal), detail: installmentsComplete ? "Parcelas do recorte atual" : "Consulta das parcelas incompleta" },
      { label: "Promessas quebradas", value: error ? "Indisponível" : broken, detail: "Na busca e loja selecionadas", href: `${hrefFor({ razao: "quebrada", recorte: "" })}#fila-cobranca` },
      { label: "Vendas com contato hoje", value: error ? "Indisponível" : contactedToday, detail: `De ${scoped.length} na busca e loja selecionadas`, href: `${hrefFor({ razao: "", recorte: "contatadas" })}#fila-cobranca` },
    ]} />
    <FinanceSummary label="Registros de hoje · todas as lojas" metrics={[
      { label: "Recebimentos registrados hoje", value: realizedToday === null ? "Indisponível" : formatCents(realizedToday), detail: "Entradas, parcelas e acordos pagos ou baixados. Todas as lojas." },
      { label: "Pedidos de acordo pelo app", value: offersError || offerCount === null ? "Indisponível" : offerCount, detail: "Pedidos pendentes de todas as lojas", href: offers.length ? "#pedidos-acordo" : undefined },
    ]} />
    {offersError && <ErrorNote retry>Não foi possível consultar os pedidos de acordo pelo app.</ErrorNote>}

    {offers.length > 0 && <section className="ob-card ch-offers" id="pedidos-acordo" aria-label="Pedidos de acordo do app">
      <div className="ob-head"><div><h2><Handshake size={15} className="mr-1 inline" aria-hidden="true" />Pedidos de acordo pelo app</h2><p>Confira termos e data da primeira parcela. {offerCount !== null && offerCount > offers.length ? `Mostrando os ${offers.length} pedidos mais antigos de ${offerCount}.` : `${offers.length} pedido(s) aguardam decisão.`}</p></div></div>
      <ul className="ch-offer-list">{offers.map((offer) => {
        const info = offerContext(offer.sale_id);
        return <li key={offer.id}>
          <div>
            {info.applicationId ? <Link className="row-title" href={`/operador/solicitacoes/${info.applicationId}#acordo`}>{info.name}</Link> : <strong>{info.name}</strong>}
            <small>{info.protocol} · {offer.installment_ids.length} parcela(s) vencida(s) · {offer.installment_count}x de até {formatCents(Number(offer.part_cents))} · total {formatCents(Number(offer.total_cents))} · 1º vencimento {formatDay(offer.first_due_on)} · pedido {formatDateTime(offer.created_at)}</small>
          </div>
          {canSend && <div className="ob-acts">
            <ModalAction label="Criar acordo" title="Conferir pedido de acordo" subtitle={info.name} triggerClassName="ob-btn is-dark"><form action={confirmAgreementProposal} className="decision-form"><input type="hidden" name="id" value={offer.id} /><input type="hidden" name="back" value="/operador/cobranca-hoje" /><p>O acordo totaliza <strong>{formatCents(Number(offer.total_cents))}</strong> em {offer.installment_count} parcela(s), com primeira parcela em {formatDay(offer.first_due_on)}.</p><label className="cancel-confirm"><input type="checkbox" required /> Conferi as condições aceitas pelo cliente no app</label><PendingSubmit className="button-primary" pendingLabel="Criando acordo…">Criar acordo</PendingSubmit></form></ModalAction>
            <form action={withdrawAgreementProposal} className="ch-refuse"><input type="hidden" name="id" value={offer.id} /><input type="hidden" name="return_to" value={returnTo} /><input name="reason" required minLength={3} maxLength={300} placeholder="Motivo da recusa" aria-label="Motivo da recusa" /><button className="ob-btn" type="submit">Recusar</button></form>
          </div>}
        </li>;
      })}</ul>
    </section>}

    <section className="ob-card ch-list-card" id="fila-cobranca" aria-labelledby="ch-list-title">
      <div className="ob-head"><div><h2 id="ch-list-title">Fila de contato</h2><p>{filtered ? `${visible.length} de ${rows.length} cliente(s) neste filtro` : `${rows.length} cliente(s) na ordem de prioridade`}</p></div>
        {!error && rows.length > 0 && canSend && <ModalAction label="Cobrar em lote" title="Enviar cobrança em lote" triggerClassName="ob-btn"><form action={sendCollectionToAll} className="decision-form ch-bulk">
          <fieldset><legend>Canais da cobrança em lote</legend>
            <label><input type="checkbox" name="channel" value="whatsapp" defaultChecked /> WhatsApp</label>
            <label><input type="checkbox" name="channel" value="email" defaultChecked /> E-mail</label>
            <label><input type="checkbox" required /> Confirmo o envio para até {Math.min(40, rows.length)} cliente(s)</label></fieldset>
          <PendingSubmit className="button-primary" pendingLabel="Enviando cobranças…"><Send size={14} aria-hidden="true" /> Cobrar quem não foi contatado hoje</PendingSubmit>
          <p className="form-microcopy">O lote considera a fila prioritária de todas as lojas. A busca e os filtros da lista não restringem o envio.</p>
        </form></ModalAction>}
      </div>
      <form method="get" className="ch-filters" role="search">

        <div className="ob-search"><Search size={16} aria-hidden="true" /><label className="screen-reader-only" htmlFor="ch-q">Buscar cliente ou loja</label><input id="ch-q" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente ou loja" /></div>
        <label className="ch-store">Loja<select name="loja" defaultValue={storeFilter}><option value="">Todas</option>{stores.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
        <label className="ch-store">Motivo<select name="razao" defaultValue={reasonFilter}><option value="">Todos</option>{Object.entries(COLLECTION_REASONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="ch-store">Contato<select name="recorte" defaultValue={contactFilter}><option value="">Todos</option><option value="contatadas">Contatadas hoje</option><option value="sem-contato">Sem contato hoje</option></select></label>
        <button className="ob-chip" type="submit">Aplicar filtros</button>
        {filtered && <Link className="ob-chip" href="/operador/cobranca-hoje">Limpar filtros</Link>}
      </form>
      {error && <ErrorNote retry>Não foi possível montar a fila de cobrança.</ErrorNote>}
      {!error && !installmentsComplete && <p className="ob-quiet">A consulta das parcelas deste recorte está incompleta. Confira a ficha da venda para ver todos os valores.</p>}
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
              <input type="hidden" name="return_to" value={returnTo} />
              <button className="ob-btn is-dark" type="submit" name="channel" value="whatsapp" title="Envia pelo WhatsApp da CredMaisPay"><MessageCircle size={14} aria-hidden="true" /> Cobrar no WhatsApp</button>
              <button className="ob-btn" type="submit" name="channel" value="email"><Mail size={14} aria-hidden="true" /> E-mail</button>
            </form>}
            {phone.length >= 10 && <a className="ob-btn" href={`https://wa.me/55${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Abrir conversa</a>}
            {phone.length >= 10 && <a className="ob-btn" href={`tel:+55${phone}`}><PhoneCall size={14} aria-hidden="true" /> Ligar</a>}
          </div>
          {canSend && <div className="ch-contact"><CollectionContactForm compact saleId={row.sale_id} installmentId={items[0]?.id} returnTo={returnTo} today={today} /></div>}
          <details className="ch-details">
            <summary className="disclosure-button">Parcelas, baixa manual e acordo</summary>
            <ul className="ch-installments">{items.map((item) => {
              const updated = Number(item.amount_cents) + lateChargesCents(Number(item.amount_cents), item.due_on, today, policy);
              return <li key={item.id}>
                <span><strong>Parcela {item.installment_number}</strong> · venceu {formatDay(item.due_on)} · {formatCents(Number(item.amount_cents))} (hoje {formatCents(updated)}){item.boleto_url ? <> · <a className="table-link" href={item.boleto_url} target="_blank" rel="noreferrer">2ª via do boleto</a></> : " · sem boleto"}</span>
                {canSend && <ManualPaymentForm kind="installment" id={item.id} returnTo={returnTo} today={today} updatedCents={updated} />}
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
    <details className="ob-card"><summary>Estado dos canais de cobrança</summary>
      <ul className="ch-channels" aria-label="Canais de cobrança">
          <li className={whatsappState === "open" ? undefined : "is-off"}><i aria-hidden="true" className={whatsappState === "open" ? "om-live" : undefined} />WhatsApp · {whatsappState === "open" ? "conectado" : whatsapp ? "desconectado" : "não configurado"}</li>
          <li className={emailReady ? undefined : "is-off"}><i aria-hidden="true" className={emailReady ? "om-live" : undefined} />E-mail · {emailReady ? "pronto" : "não configurado"}</li>
        </ul>
        {whatsappState !== "open" && <p className="ob-quiet">Sem WhatsApp, use e-mail ou “Abrir conversa” no seu celular.</p>}
    </details>
    {!error && <details className="ob-card"><summary className="disclosure-button">Faixas de atraso</summary><p className="ob-quiet">Maior atraso de cada cliente</p>
        <ul className="ob-bars">{ranges.map((range) => <li key={range.label}><div><span>{range.label} · {formatCents(range.cents)}</span><span className="ob-track"><i className="om-grow" style={{ width: `${range.count / rangeMax * 100}%` }} /></span><b>{range.count}</b></div></li>)}</ul>
      </details>}
    <FinanceTools title="Ferramentas de cobrança" items={[
      { label: "Parcelas vencidas", description: "Consulte a carteira além da fila prioritária.", href: "/operador/vencidas" },
      { label: "Cobrança em lote", description: "Importe boletos ou baixas de pagamentos externos por planilha.", href: "/operador/cobrancas/lote" },
      { label: "Avisos automáticos", description: "Investigue lembretes que falharam ou aguardam envio.", href: "/operador/cobrancas/lembretes" },
    ]} />
  </CollectionContactFeedback></div>;
}
