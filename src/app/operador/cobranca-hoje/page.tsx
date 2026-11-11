import Link from "next/link";
import { Handshake, Mail, MessageCircle, PhoneCall, Send } from "lucide-react";
import { sendCollectionNow, sendCollectionToAll } from "@/app/actions/collection-send";
import { confirmAgreementProposal } from "@/app/actions/wave2";
import { withdrawAgreementProposal } from "@/app/actions/operator-edits";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { CollectionContactForm } from "@/components/billing/collection-contact";
import { CollectionContactFeedback } from "@/components/operator/collection-contact-form";
import { RingChart, SegmentBar } from "@/components/charts";
import { ErrorNote } from "@/components/ui";
import { getConnectionState, getEvolutionConfig } from "@/lib/whatsapp/evolution";
import { lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

type Row = { sale_id: string; application_id: string; store_name: string; customer_name: string; phone: string; overdue_cents: number; overdue_count: number; max_days_late: number; last_contact_at: string | null; promised_on: string | null; broken_promise: boolean; priority: number };
type Installment = { id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; boleto_url: string | null; digitable_line: string | null };
type OfferRequest = { id: string; sale_id: string; installment_count: number; part_cents: number; total_cents: number; first_due_on: string; created_at: string; installment_ids: string[] };

/** Who to contact first today, with one-click collection by WhatsApp/e-mail and manual write-offs. */
export default async function CollectionTodayPage({ searchParams }: { searchParams: Promise<{ cobranca?: string; via?: string; motivo?: string; enviadas?: string; total?: string; baixa?: string; erro?: string; acordo?: string; proposta?: string; contato?: string }> }) {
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
  const { data: installmentRows } = rows.length
    ? await client.from("installments").select("id, sale_id, installment_number, due_on, amount_cents, boleto_url, digitable_line").in("sale_id", rows.slice(0, 200).map((row) => row.sale_id)).not("status", "in", "(paid,cancelled)").is("agreement_id", null).lt("due_on", today).order("due_on")
    : { data: [] as Installment[] };
  const bySale = new Map<string, Installment[]>();
  for (const item of (installmentRows ?? []) as Installment[]) bySale.set(item.sale_id, [...(bySale.get(item.sale_id) ?? []), item]);
  const total = rows.reduce((sum, row) => sum + Number(row.overdue_cents), 0);
  const broken = rows.filter((row) => row.broken_promise).length;

  const contactedToday = rows.filter((row) => row.last_contact_at && new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(row.last_contact_at)) === today).length;
  const reasons = [
    { label: "Promessa não cumprida", value: broken, color: "var(--chart-4)" },
    { label: "Promessa para hoje", value: rows.filter((row) => !row.broken_promise && row.promised_on === today).length, color: "var(--chart-3)" },
    { label: "Nunca contatado", value: rows.filter((row) => !row.broken_promise && row.promised_on !== today && !row.last_contact_at).length, color: "var(--chart-1)" },
    { label: "Já contatado antes", value: rows.filter((row) => !row.broken_promise && row.promised_on !== today && row.last_contact_at).length, color: "var(--chart-2)" },
  ];
  const ranges = [[1, 15], [16, 30], [31, 60], [61, 90], [91, Infinity]].map(([from, to], index) => {
    const inRange = rows.filter((row) => Number(row.max_days_late) >= from && Number(row.max_days_late) <= to);
    return { label: to === Infinity ? "mais de 90 dias" : `${from} a ${to} dias`, value: inRange.length, display: `${inRange.length} cliente(s)`, detail: formatCents(inRange.reduce((sum, row) => sum + Number(row.overdue_cents), 0)), color: ["var(--chart-2)", "var(--chart-1)", "var(--chart-3)", "var(--chart-5)", "var(--chart-4)"][index] };
  });
  const whatsapp = getEvolutionConfig();
  const whatsappState = whatsapp ? await getConnectionState(whatsapp).catch(() => "unknown") : "off";
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
  return <div className="page-content"><CollectionContactFeedback>
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Cobrança de hoje</h1><p>Na ordem de prioridade: promessas quebradas, promessas para hoje, sem contato recente e maior atraso. Quem tem promessa futura ou acordo ativo fica de fora.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/operador/vencidas">Todas as vencidas</Link><Link className="button-secondary" href="/operador/cobrancas/lote">Baixas em lote</Link></div></div>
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
    <div className="money-hero">
      <div><small>A recuperar na lista de hoje</small><strong>{formatCents(total)}</strong></div>
      <dl className="money-hero-facts"><div><dt>Clientes para contatar</dt><dd>{rows.length}</dd></div><div className={broken ? "is-hot" : undefined}><dt>Promessas quebradas</dt><dd>{broken}</dd></div><div><dt>Já contatados hoje</dt><dd>{contactedToday}</dd></div><div><dt>Pedidos de acordo</dt><dd>{offers.length}</dd></div></dl>
    </div>
    <div className="work-layout"><div className="collect-col">
    {offers.length > 0 && <section className="detail-card collect-offers" id="pedidos-acordo" aria-label="Pedidos de acordo do app">
      <h2><Handshake size={15} className="mr-1 inline" />Pedidos de acordo pelo app ({offers.length})</h2>
      <p className="text-muted">O cliente escolheu uma oferta pronta (regras em Configurações). Confira e crie o acordo; a decisão é sua.</p>
      <ul className="collect-offer-list">{offers.map((offer) => {
        const info = offerContext(offer.sale_id);
        return <li key={offer.id}>
          <div>
            {info.applicationId ? <Link className="row-title" href={`/operador/solicitacoes/${info.applicationId}#acordo`}>{info.name}</Link> : <strong>{info.name}</strong>}
            <small>{info.protocol} · {offer.installment_ids.length} parcela(s) vencida(s) · {offer.installment_count}x de até {formatCents(Number(offer.part_cents))} · total {formatCents(Number(offer.total_cents))} · 1º vencimento {formatDay(offer.first_due_on)} · pedido {formatDateTime(offer.created_at)}</small>
          </div>
          {canSend && <div className="inline-actions">
            <form action={confirmAgreementProposal}><input type="hidden" name="id" value={offer.id} /><input type="hidden" name="back" value="/operador/cobranca-hoje" /><button className="button-primary" type="submit">Criar o acordo</button></form>
            <form action={withdrawAgreementProposal} className="inline-actions"><input type="hidden" name="id" value={offer.id} /><input type="hidden" name="return_to" value="/operador/cobranca-hoje" /><input name="reason" required minLength={3} maxLength={300} placeholder="Motivo da recusa" aria-label="Motivo da recusa" /><button className="button-secondary" type="submit">Recusar</button></form>
          </div>}
        </li>;
      })}</ul>
    </section>}
    {rows.length > 0 && canSend && <form action={sendCollectionToAll} className="detail-card bulk-collect">
      <strong><Send size={15} className="mr-1 inline" />Cobrar todos que ainda não foram contatados hoje</strong>
      <label><input type="checkbox" name="channel" value="whatsapp" defaultChecked /> WhatsApp</label>
      <label><input type="checkbox" name="channel" value="email" defaultChecked /> E-mail</label>
      <label><input type="checkbox" required /> Confirmo o envio para até {Math.min(40, rows.length)} cliente(s)</label>
      <button className="button-primary" type="submit">Enviar cobrança (até 40)</button>
      <small className="text-muted">Mensagem com as parcelas, o valor atualizado e os boletos. Cada envio fica no histórico de cobrança.</small>
    </form>}
    {error && <ErrorNote retry>Não foi possível montar a fila de cobrança.</ErrorNote>}
    {!error && rows.length === 0 && <div className="queue-empty"><PhoneCall size={30} aria-hidden="true" /><strong>Ninguém para cobrar hoje</strong><span>Quem tem promessa futura ou acordo ativo fica fora desta lista. As parcelas vencidas continuam em Vencidas.</span><Link className="button-secondary" href="/operador/vencidas">Ver todas as vencidas</Link></div>}
    <ol className="collect-list">{rows.map((row, index) => {
      const phone = row.phone.replace(/\D/g, "");
      const items = bySale.get(row.sale_id) ?? [];
      const text = `Olá, ${row.customer_name.split(" ")[0]}! Aqui é da CredMaisPay, sobre o crediário da ${row.store_name}. Consta ${Number(row.overdue_count)} parcela(s) em aberto, no total de ${formatCents(Number(row.overdue_cents))}. Podemos ajudar a regularizar?`;
      return <li key={row.sale_id} className={row.broken_promise ? "is-urgent" : ""}>
        <span className="collect-rank">{index + 1}</span>
        <div className="collect-main">
          <Link className="row-title" href={`/operador/solicitacoes/${row.application_id}`}>{row.customer_name}</Link>
          <small>{row.store_name} · {Number(row.overdue_count)} parcela(s) · {row.max_days_late} dia(s) de atraso · {formatCents(Number(row.overdue_cents))}</small>
          <small>{row.broken_promise && row.promised_on ? `Promessa não cumprida (${formatDay(row.promised_on)})` : row.promised_on ? `Promessa para ${formatDay(row.promised_on)}` : row.last_contact_at ? `Último contato ${formatDateTime(row.last_contact_at)}` : "Nunca contatado"}</small>
        </div>
        <div className="inline-actions">
          {canSend && <form action={sendCollectionNow} className="inline-actions">
            <input type="hidden" name="sale_id" value={row.sale_id} />
            <input type="hidden" name="return_to" value="/operador/cobranca-hoje" />
            <button className="button-primary" type="submit" name="channel" value="whatsapp" title="Envia pelo WhatsApp da CredMaisPay"><MessageCircle size={14} /> Cobrar no WhatsApp</button>
            <button className="button-secondary" type="submit" name="channel" value="email"><Mail size={14} /> Cobrar por e-mail</button>
          </form>}
          {phone.length >= 10 && <a className="button-secondary" href={`https://wa.me/55${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Abrir conversa</a>}
          {phone.length >= 10 && <a className="button-secondary" href={`tel:+55${phone}`}><PhoneCall size={14} /> Ligar</a>}
        </div>
        {canSend && <CollectionContactForm compact saleId={row.sale_id} installmentId={items[0]?.id} returnTo="/operador/cobranca-hoje" today={today} />}
        <details className="collect-details">
          <summary className="disclosure-button">Parcelas, baixa manual e acordo</summary>
          <ul className="collect-installments">{items.map((item) => {
            const updated = Number(item.amount_cents) + lateChargesCents(Number(item.amount_cents), item.due_on, today, policy);
            return <li key={item.id}>
              <span><strong>Parcela {item.installment_number}</strong> · venceu {formatDay(item.due_on)} · {formatCents(Number(item.amount_cents))} (hoje {formatCents(updated)}){item.boleto_url ? <> · <a className="table-link" href={item.boleto_url} target="_blank" rel="noreferrer">boleto</a></> : " · sem boleto"}</span>
              {canSend && <ManualPaymentForm kind="installment" id={item.id} returnTo="/operador/cobranca-hoje" today={today} updatedCents={updated} />}
            </li>;
          })}</ul>
          <div className="inline-actions mt-2">
            <Link className="button-secondary" href={`/operador/solicitacoes/${row.application_id}#acordo`}><Handshake size={14} /> Fazer acordo</Link>            <a className="button-secondary" href={`/operador/cobranca/carta?venda=${row.sale_id}`}>Carta de cobrança (PDF)</a>
            <a className="button-secondary" href={`/operador/cobranca/carta?venda=${row.sale_id}&tipo=notificacao`}>Notificação extrajudicial (PDF)</a>
          </div>
        </details>
      </li>;
    })}</ol>
    </div>
    <aside className="work-rail" aria-label="Progresso, motivos e canais">
      <section className="panel"><RingChart title="Progresso de hoje" caption="Contatados da lista" share={rows.length ? contactedToday / rows.length : 0} center={`${contactedToday}/${rows.length}`} centerLabel="contatados" rows={[
        { label: "Contatados hoje", display: String(contactedToday), tone: "solid" },
        { label: "Faltam", display: String(Math.max(0, rows.length - contactedToday)), tone: "hollow" },
      ]} /></section>
      <section className="panel"><SegmentBar title="Por que estão na lista" parts={reasons.map((reason) => ({ ...reason, display: String(reason.value) }))} /></section>
      <section className="panel"><SegmentBar title="Faixas de atraso" caption="Maior atraso de cada cliente" parts={ranges} /></section>
      <section className="panel"><h2>Canais de cobrança</h2><ul className="channel-list">
        <li className={whatsappState === "open" ? undefined : "is-off"}><span>WhatsApp</span><small>{whatsappState === "open" ? "Conectado" : whatsapp ? "Desconectado" : "Não configurado"}</small></li>
        <li className={emailReady ? undefined : "is-off"}><span>E-mail</span><small>{emailReady ? "Pronto" : "Não configurado"}</small></li>
      </ul>{whatsappState !== "open" && <p className="form-microcopy">Sem WhatsApp, use e-mail ou “Abrir conversa” no seu celular.</p>}</section>
      <section className="panel"><h2>Atalhos</h2><ul className="rail-links"><li><Link href="/operador/vencidas">Todas as vencidas</Link></li><li><Link href="/operador/cobrancas/lote">Baixas em lote</Link></li><li><Link href="/operador/cobrancas/lembretes">Avisos automáticos</Link></li><li><Link href="/operador/conciliacao">Conciliação</Link></li></ul></section>
    </aside>
    </div>
  </CollectionContactFeedback></div>;
}
