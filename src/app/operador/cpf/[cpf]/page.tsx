import Link from "next/link";
import { notFound } from "next/navigation";
import { ShieldAlert, Wallet } from "lucide-react";
import { setCreditLimit } from "@/app/actions/improvements";
import { ApplicationStatus, Metric } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

/** Read-only view of one CPF across every store: requests, sales, open balance and restrictions. */
export default async function CpfOverviewPage({ params, searchParams }: { params: Promise<{ cpf: string }>; searchParams: Promise<{ limite?: string; erro?: string }> }) {
  const [{ cpf: raw }, query] = await Promise.all([params, searchParams]);
  const cpf = raw.replace(/\D/g, "");
  if (cpf.length !== 11) notFound();
  const { client, membership } = await requireOperator();
  const canCredit = operatorCan(membership.operator_role ?? "admin", "credit");
  const today = todayInBrazil();
  const [{ data: customers }, { data: restriction }, { data: limit }] = await Promise.all([
    client.from("customers").select("id, store_id, full_name, phone, email, city, state, created_at").eq("cpf", cpf),
    client.from("cpf_restrictions").select("reason, created_at").eq("cpf", cpf).is("removed_at", null).maybeSingle(),
    client.from("cpf_credit_limits").select("limit_cents, reason, set_at").eq("cpf", cpf).maybeSingle(),
  ]);
  const customerIds = (customers ?? []).map((row) => row.id);
  const [{ data: applications }, { data: stores }] = await Promise.all([
    selectByIds<{ id: string; store_id: string; protocol: string; status: string; proposed_sale_amount_cents: number; created_at: string }>(client, "applications", "id, store_id, protocol, status, proposed_sale_amount_cents, created_at", customerIds, "customer_id"),
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", (customers ?? []).map((row) => row.store_id)),
  ]);
  const { data: sales } = await selectByIds<{ id: string; application_id: string; status: string; sale_amount_cents: number }>(client, "sales", "id, application_id, status, sale_amount_cents", applications.map((row) => row.id), "application_id");
  const { data: installments } = await selectByIds<{ sale_id: string; amount_cents: number; due_on: string; status: string }>(client, "installments", "sale_id, amount_cents, due_on, status", sales.map((row) => row.id), "sale_id");
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const open = installments.filter((row) => row.status !== "paid" && row.status !== "cancelled");
  const openCents = open.reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const overdue = open.filter((row) => row.due_on < today);
  const overdueCents = overdue.reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const paidCount = installments.filter((row) => row.status === "paid").length;
  const name = customers?.[0]?.full_name ?? "CPF sem cadastro";
  const back = `/operador/cpf/${cpf}`;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Visão do CPF · todas as lojas</p><h1>{name}</h1><p>{formatCpf(cpf)} · somente leitura. A decisão de crédito continua manual em cada solicitação.</p></div></div>
    {query.limite && <div className="info-banner" role="status">Limite de crédito atualizado.</div>}
    {query.erro === "limite" && <div className="form-error" role="alert">Informe um limite válido em reais.</div>}
    {restriction && <div className="form-error" role="alert"><ShieldAlert size={14} className="mr-1 inline" />CPF na lista interna de restrição desde {formatDateTime(restriction.created_at)}: {restriction.reason}</div>}
    <section className="metric-grid">
      <Metric label="Lojas" value={new Set((customers ?? []).map((row) => row.store_id)).size} note={`${applications.length} solicitação(ões)`} icon={<Wallet size={16} />} />
      <Metric label="Em aberto" value={formatCents(openCents)} note={`${open.length} parcela(s)`} icon={<Wallet size={16} />} />
      <Metric label="Vencido" value={formatCents(overdueCents)} note={`${overdue.length} parcela(s)`} icon={<Wallet size={16} />} accent={overdue.length > 0} />
      <Metric label="Limite manual" value={limit ? formatCents(Number(limit.limit_cents)) : "Sem limite"} note={`${paidCount} parcela(s) paga(s)`} icon={<Wallet size={16} />} />
    </section>
    <div className="detail-main">
      <section className="panel">
        <div className="panel-header"><div><h2>Solicitações em todas as lojas</h2><p>Mais recentes primeiro</p></div><span className="count-pill">{applications.length}</span></div>
        {applications.length === 0 ? <p className="empty-state">Nenhuma solicitação.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[620px]">
          <thead><tr><th>Protocolo</th><th>Loja</th><th>Valor</th><th>Status</th><th>Criada</th></tr></thead>
          <tbody>{[...applications].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((row) => <tr key={row.id}>
            <td><Link className="row-title" href={`/operador/solicitacoes/${row.id}`}>{row.protocol}</Link></td>
            <td>{storeName.get(row.store_id) ?? "—"}</td><td>{formatCents(Number(row.proposed_sale_amount_cents))}</td>
            <td><ApplicationStatus status={row.status} /></td><td>{formatDateTime(row.created_at)}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      <aside className="side-stack">
        <section className="detail-card">
          <h2>Cadastros</h2><p>Dados informados por cada loja.</p>
          <ol className="timeline">{(customers ?? []).map((row) => <li key={row.id}><strong>{storeName.get(row.store_id) ?? "Loja"}</strong><small>{formatDay(row.created_at.slice(0, 10))}</small><span>{row.phone} · {row.email} · {[row.city, row.state].filter(Boolean).join("/")}</span></li>)}</ol>
        </section>
        <section className="detail-card">
          <h2>Limite de crédito manual</h2><p>Referência para a análise: o sistema avisa quando a proposta mais o saldo em aberto passam do limite. Não bloqueia.</p>
          {limit && <p className="status-explainer">Atual: {formatCents(Number(limit.limit_cents))}{limit.reason ? ` · ${limit.reason}` : ""} · definido em {formatDateTime(limit.set_at)}</p>}
          {canCredit ? <form action={setCreditLimit} className="decision-form">
            <input type="hidden" name="cpf" value={cpf} /><input type="hidden" name="return_to" value={back} />
            <div className="form-field"><label htmlFor="limit">Limite (R$)</label><input id="limit" name="limit" inputMode="decimal" defaultValue={limit ? (Number(limit.limit_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="Ex.: 2.000,00" /></div>
            <div className="form-field"><label htmlFor="limit-reason">Motivo (opcional)</label><input id="limit-reason" name="reason" maxLength={300} defaultValue={limit?.reason ?? ""} /></div>
            <div className="inline-actions"><button className="button-primary" type="submit">Salvar limite</button>{limit && <button className="button-secondary" type="submit" name="remove" value="1">Remover limite</button>}</div>
          </form> : <p className="status-explainer">Somente analistas e administradores definem limites.</p>}
        </section>
      </aside>
    </div>
  </div>;
}
