import { notFound } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { setCreditLimit } from "@/app/actions/improvements";
import { CustomerFile } from "@/components/customer-file";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatCpf, formatDateTime, formatDay } from "@/lib/ui/labels";

/** Read-only view of one CPF across every store: requests, sales, open balance and restrictions. */
export default async function CpfOverviewPage({ params, searchParams }: { params: Promise<{ cpf: string }>; searchParams: Promise<{ limite?: string; erro?: string }> }) {
  const [{ cpf: raw }, query] = await Promise.all([params, searchParams]);
  const cpf = raw.replace(/\D/g, "");
  if (cpf.length !== 11) notFound();
  const { client, membership } = await requireOperator();
  const canCredit = operatorCan(membership.operator_role ?? "admin", "credit");
  const [{ data: customers }, { data: restriction }, { data: limit }] = await Promise.all([
    client.from("customers").select("id, store_id, full_name, phone, email, city, state, created_at").eq("cpf", cpf),
    client.from("cpf_restrictions").select("reason, created_at").eq("cpf", cpf).is("removed_at", null).maybeSingle(),
    client.from("cpf_credit_limits").select("limit_cents, reason, set_at").eq("cpf", cpf).maybeSingle(),
  ]);
  const customerIds = (customers ?? []).map((row) => row.id);
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", (customers ?? []).map((row) => row.store_id));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const name = customers?.[0]?.full_name ?? "CPF sem cadastro";
  const back = `/operador/cpf/${cpf}`;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Ficha do cliente · todas as lojas</p><h1>{name}</h1><p>{formatCpf(cpf)} · somente leitura. A decisão de crédito continua manual em cada solicitação.</p></div></div>
    {query.limite && <div className="info-banner" role="status">Limite de crédito atualizado.</div>}
    {query.erro === "limite" && <div className="form-error" role="alert">Informe um limite válido em reais.</div>}
    {restriction && <div className="form-error" role="alert"><ShieldAlert size={14} className="mr-1 inline" />CPF na lista interna de restrição desde {formatDateTime(restriction.created_at)}: {restriction.reason}</div>}
    <div className="settings-columns mb-3">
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
    </div>
    <CustomerFile client={client} customerIds={customerIds} area="operator" storeNames={storeName} />
  </div>;
}
