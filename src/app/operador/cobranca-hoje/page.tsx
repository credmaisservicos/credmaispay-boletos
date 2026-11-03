import Link from "next/link";
import { Handshake, Mail, MessageCircle, PhoneCall, Send } from "lucide-react";
import { sendCollectionNow, sendCollectionToAll } from "@/app/actions/collection-send";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { CollectionContactForm } from "@/components/billing/collection-contact";
import { ErrorNote, Metric } from "@/components/ui";
import { lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

type Row = { sale_id: string; application_id: string; store_name: string; customer_name: string; phone: string; overdue_cents: number; overdue_count: number; max_days_late: number; last_contact_at: string | null; promised_on: string | null; broken_promise: boolean; priority: number };
type Installment = { id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; boleto_url: string | null; digitable_line: string | null };

/** Who to contact first today, with one-click collection by WhatsApp/e-mail and manual write-offs. */
export default async function CollectionTodayPage({ searchParams }: { searchParams: Promise<{ cobranca?: string; via?: string; motivo?: string; enviadas?: string; total?: string; baixa?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const canSend = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const [{ data, error }, { data: policyRow }] = await Promise.all([
    client.rpc("collection_queue_today"),
    client.from("platform_settings").select("late_fee_bps, late_interest_monthly_bps").eq("singleton", true).maybeSingle(),
  ]);
  const rows = (data ?? []) as Row[];
  const policy = readCollectionPolicy(policyRow);
  const { data: installmentRows } = rows.length
    ? await client.from("installments").select("id, sale_id, installment_number, due_on, amount_cents, boleto_url, digitable_line").in("sale_id", rows.slice(0, 200).map((row) => row.sale_id)).not("status", "in", "(paid,cancelled)").is("agreement_id", null).lt("due_on", today).order("due_on")
    : { data: [] as Installment[] };
  const bySale = new Map<string, Installment[]>();
  for (const item of (installmentRows ?? []) as Installment[]) bySale.set(item.sale_id, [...(bySale.get(item.sale_id) ?? []), item]);
  const total = rows.reduce((sum, row) => sum + Number(row.overdue_cents), 0);
  const broken = rows.filter((row) => row.broken_promise).length;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança</p><h1>Cobrança do dia</h1><p>Na ordem de prioridade: promessas quebradas, promessas para hoje, sem contato recente e maior atraso. Quem tem promessa futura ou acordo ativo fica de fora.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/operador/vencidas">Todas as vencidas</Link><Link className="button-secondary" href="/operador/cobrancas/lote">Baixas em lote</Link></div></div>
    {params.cobranca === "enviada" && <div className="info-banner" role="status">Cobrança enviada por {params.via}. O contato ficou registrado no histórico.</div>}
    {params.cobranca === "falhou" && <ErrorNote>Não foi enviada: {params.motivo}.</ErrorNote>}
    {params.cobranca === "lote" && <div className="info-banner" role="status">Cobrança enviada para {params.enviadas} de {params.total} cliente(s) sem contato hoje.</div>}
    {params.cobranca === "erro" && <ErrorNote>Escolha WhatsApp e/ou e-mail.</ErrorNote>}
    {params.cobranca === "permissao" && <ErrorNote>Só o financeiro ou um administrador envia cobrança ao cliente.</ErrorNote>}
    {params.baixa && <div className="info-banner" role="status">Baixa registrada. O repasse da loja foi gerado.</div>}
    {params.erro === "baixa" && <ErrorNote>Não foi possível dar baixa. Confira a data (até hoje).</ErrorNote>}
    <section className="metric-grid" aria-label="Resumo">
      <Metric label="Para contatar hoje" value={rows.length} note="clientes com parcela vencida" icon={<PhoneCall size={16} />} accent={rows.length > 0} />
      <Metric label="Em atraso" value={formatCents(total)} note="soma das parcelas vencidas" icon={<PhoneCall size={16} />} />
      <Metric label="Promessas quebradas" value={broken} note="combinaram e não pagaram" icon={<PhoneCall size={16} />} accent={broken > 0} />
    </section>
    {rows.length > 0 && canSend && <form action={sendCollectionToAll} className="detail-card bulk-collect">
      <strong><Send size={15} className="mr-1 inline" />Cobrar todos que ainda não foram contatados hoje</strong>
      <label><input type="checkbox" name="channel" value="whatsapp" defaultChecked /> WhatsApp</label>
      <label><input type="checkbox" name="channel" value="email" defaultChecked /> E-mail</label>
      <label><input type="checkbox" required /> Confirmo o envio para até {Math.min(40, rows.length)} cliente(s)</label>
      <button className="button-primary" type="submit">Enviar cobrança (até 40)</button>
      <small className="text-muted">Mensagem com as parcelas, o valor atualizado e os boletos. Cada envio fica no histórico de cobrança.</small>
    </form>}
    {error && <ErrorNote>Não foi possível montar a fila de cobrança.</ErrorNote>}
    {!error && rows.length === 0 && <p className="empty-state">Ninguém para contatar hoje. Promessas futuras e acordos ativos ficam fora desta lista. <Link className="table-link" href="/operador/vencidas">Ver todas as vencidas</Link></p>}
    <ol className="collect-list">{rows.map((row, index) => {
      const phone = row.phone.replace(/\D/g, "");
      const items = bySale.get(row.sale_id) ?? [];
      const text = `Olá, ${row.customer_name.split(" ")[0]}! Aqui é da CredMaisPay, sobre o crediário da ${row.store_name}. Consta ${Number(row.overdue_count)} parcela(s) em aberto, no total de ${formatCents(Number(row.overdue_cents))}. Podemos ajudar a regularizar?`;
      return <li key={row.sale_id} className={row.broken_promise ? "is-urgent" : ""}>
        <span className="collect-rank">{index + 1}</span>
        <div className="collect-main">
          <Link className="row-title" href={`/operador/solicitacoes/${row.application_id}`}>{row.customer_name}</Link>
          <small>{row.store_name} · {Number(row.overdue_count)} parcela(s) · {row.max_days_late} dia(s) de atraso · {formatCents(Number(row.overdue_cents))}</small>
          <small>{row.broken_promise && row.promised_on ? `Promessa quebrada (${formatDay(row.promised_on)})` : row.promised_on ? `Promessa para ${formatDay(row.promised_on)}` : row.last_contact_at ? `Último contato ${formatDateTime(row.last_contact_at)}` : "Nunca contatado"}</small>
        </div>
        <div className="inline-actions">
          <form action={sendCollectionNow} className="inline-actions">
            <input type="hidden" name="sale_id" value={row.sale_id} />
            <input type="hidden" name="return_to" value="/operador/cobranca-hoje" />
            <button className="button-primary" type="submit" name="channel" value="whatsapp" title="Envia pelo WhatsApp da CredMaisPay"><MessageCircle size={14} /> Cobrar no WhatsApp</button>
            <button className="button-secondary" type="submit" name="channel" value="email"><Mail size={14} /> Cobrar por e-mail</button>
          </form>
          {phone.length >= 10 && <a className="button-secondary" href={`https://wa.me/55${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Abrir conversa</a>}
          {phone.length >= 10 && <a className="button-secondary" href={`tel:+55${phone}`}><PhoneCall size={14} /> Ligar</a>}
        </div>
        {canSend && <CollectionContactForm compact saleId={row.sale_id} installmentId={items[0]?.id} returnTo="/operador/cobranca-hoje" today={today} />}
        <details className="collect-details">
          <summary>Parcelas, baixa manual e acordo</summary>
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
  </div>;
}
