import Link from "next/link";
import { MessageCircle, PhoneCall } from "lucide-react";
import { ErrorNote, Metric } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";

type Row = { sale_id: string; application_id: string; store_name: string; customer_name: string; phone: string; overdue_cents: number; overdue_count: number; max_days_late: number; last_contact_at: string | null; promised_on: string | null; broken_promise: boolean; priority: number };

/** Who to contact first today: broken promises, promises due today, no recent contact, most days late. */
export default async function CollectionTodayPage() {
  const { client } = await requireOperator();
  const { data, error } = await client.rpc("collection_queue_today");
  const rows = (data ?? []) as Row[];
  const total = rows.reduce((sum, row) => sum + Number(row.overdue_cents), 0);
  const broken = rows.filter((row) => row.broken_promise).length;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança</p><h1>Cobrança do dia</h1><p>Lista na ordem de prioridade: promessas quebradas, promessas para hoje, clientes sem contato recente e maior atraso. Quem tem promessa futura ou acordo ativo fica de fora.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/operador/vencidas">Todas as vencidas</Link></div></div>
    <section className="metric-grid" aria-label="Resumo">
      <Metric label="Para contatar hoje" value={rows.length} note="clientes com parcela vencida" icon={<PhoneCall size={16} />} accent={rows.length > 0} />
      <Metric label="Em atraso" value={formatCents(total)} note="soma das parcelas vencidas" icon={<PhoneCall size={16} />} />
      <Metric label="Promessas quebradas" value={broken} note="combinaram e não pagaram" icon={<PhoneCall size={16} />} accent={broken > 0} />
    </section>
    {error && <ErrorNote>Não foi possível montar a fila de cobrança.</ErrorNote>}
    {!error && rows.length === 0 && <p className="empty-state">Ninguém para contatar hoje.</p>}
    <ol className="collect-list">{rows.map((row, index) => {
      const phone = row.phone.replace(/\D/g, "");
      const text = `Olá, ${row.customer_name.split(" ")[0]}! Aqui é da CredMaisPay, sobre o crediário da ${row.store_name}. Consta ${Number(row.overdue_count)} parcela(s) em aberto, no total de ${formatCents(Number(row.overdue_cents))}. Podemos ajudar a regularizar?`;
      return <li key={row.sale_id} className={row.broken_promise ? "is-urgent" : ""}>
        <span className="collect-rank">{index + 1}</span>
        <div className="collect-main">
          <Link className="row-title" href={`/operador/solicitacoes/${row.application_id}`}>{row.customer_name}</Link>
          <small>{row.store_name} · {Number(row.overdue_count)} parcela(s) · {row.max_days_late} dia(s) de atraso · {formatCents(Number(row.overdue_cents))}</small>
          <small>{row.broken_promise && row.promised_on ? `Promessa quebrada (${formatDay(row.promised_on)})` : row.promised_on ? `Promessa para ${formatDay(row.promised_on)}` : row.last_contact_at ? `Último contato ${formatDateTime(row.last_contact_at)}` : "Nunca contatado"}</small>
        </div>
        <div className="inline-actions">
          {phone.length >= 10 && <a className="button-primary" href={`https://wa.me/55${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>}
          {phone.length >= 10 && <a className="button-secondary" href={`tel:+55${phone}`}><PhoneCall size={14} /> Ligar</a>}
          <Link className="button-secondary" href={`/operador/solicitacoes/${row.application_id}#cobranca`}>Registrar contato</Link>
        </div>
      </li>;
    })}</ol>
  </div>;
}
