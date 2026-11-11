import { RestrictionOverview } from "@/components/operator/restriction-overview";
import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { addCpfRestriction, removeCpfRestriction } from "@/app/actions/operations";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";

const MESSAGES: Record<string, string> = {
  dados: "Informe um CPF com 11 dígitos e o motivo (5 a 500 caracteres).",
  duplicado: "Este CPF já está na lista.",
  salvar: "Não foi possível incluir o CPF.",
  motivo: "Informe o motivo da retirada (5 a 500 caracteres).",
  remover: "Não foi possível retirar o CPF da lista.",
};

type Restriction = { id: string; cpf: string; reason: string; created_at: string; removed_at: string | null; removed_reason: string | null };

/** Internal list of restricted CPFs: only a warning in the analysis; the decision stays human. */
export default async function CpfRestrictionsPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string; removido?: string; q?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canEdit = operatorCan(membership.operator_role ?? "admin", "credit");
  const q = queryText(params.q).replace(/\D/g, "").slice(0, 11);
  // Active and removed are read apart, so a long removal history never pushes active CPFs out of the list.
  const list = (removedOnes: boolean) => {
    const base = client.from("cpf_restrictions").select("id, cpf, reason, created_at, removed_at, removed_reason").order("created_at", { ascending: false }).limit(300);
    const scoped = removedOnes ? base.not("removed_at", "is", null) : base.is("removed_at", null);
    return q ? scoped.like("cpf", `%${q}%`) : scoped;
  };
  const [{ data: activeData, error: activeError }, { data: removedData, error: removedError }] = await Promise.all([list(false), list(true)]);
  const error = activeError ?? removedError;
  const active = (activeData ?? []) as Restriction[];
  const removed = (removedData ?? []) as Restriction[];
  const { data: customers } = await selectByIds<{ id: string; cpf: string }>(client, "customers", "id, cpf", active.map((row) => row.cpf), "cpf");
  const { data: applications } = await selectByIds<{ id: string; customer_id: string; protocol: string; status: string }>(client, "applications", "id, customer_id, protocol, status", customers.map((row) => row.id), "customer_id");
  const cpfByCustomer = new Map(customers.map((row) => [row.id, row.cpf]));
  const openByCpf = new Map<string, { id: string; protocol: string }[]>();
  for (const application of applications) {
    if (!["submitted", "in_review", "needs_information", "approved"].includes(application.status)) continue;
    const cpf = cpfByCustomer.get(application.customer_id);
    if (cpf) openByCpf.set(cpf, [...(openByCpf.get(cpf) ?? []), { id: application.id, protocol: application.protocol }]);
  }

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Análise de crédito</p><h1>Restrições internas de CPF</h1><p>CPFs marcados pela equipe de crédito. A análise mostra um aviso; nada é bloqueado automaticamente e a decisão continua humana. As lojas não veem esta lista.</p></div></div>
    <RestrictionOverview client={client} withOpenApplication={openByCpf.size} />
    {params.salvo && <div className="info-banner" role="status">CPF incluído na lista.</div>}
    {params.removido && <div className="info-banner" role="status">CPF retirado da lista. O histórico fica guardado.</div>}
    {params.erro && <div className="form-error mb-4" role="alert">{MESSAGES[params.erro] ?? "Não foi possível concluir."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}

    <div className="detail-main">
      <section className="panel">
        <div className="panel-header"><div><h2>Em vigor</h2><p>Mais recentes primeiro{active.length === 300 ? " · mostrando os 300 últimos registros; busque pelo CPF para achar os mais antigos" : ""}</p></div><span className="count-pill">{active.length}</span></div>
        <form method="get" className="search-form" role="search">
          <label className="screen-reader-only" htmlFor="restriction-search">Buscar CPF</label>
          <input id="restriction-search" name="q" inputMode="numeric" defaultValue={q} placeholder="Buscar por CPF" />
          <button className="button-secondary" type="submit">Buscar</button>
        </form>
        {!error && active.length === 0 && <p className="empty-state">Nenhum CPF na lista{q ? " para esta busca" : ""}.{canEdit && !q ? " Para incluir, use o quadro “Incluir CPF”." : ""}</p>}
        <ul className="action-list">{active.map((row) => <li key={row.id} className="action-item is-danger">
          <div className="min-w-0"><strong><Link className="table-link" href={`/operador/cpf/${row.cpf}`}>{formatCpf(row.cpf)}</Link></strong><small>{row.reason}</small><small>Incluído em {formatDateTime(row.created_at)}</small>
            {(openByCpf.get(row.cpf) ?? []).map((item) => <small key={item.id}>Solicitação em aberto: <Link className="table-link" href={`/operador/solicitacoes/${item.id}`}>{item.protocol}</Link></small>)}
          </div>
          {canEdit && <details className="boleto-details shrink-0"><summary className="cursor-pointer font-semibold text-brand disclosure-button">Retirar</summary>
            <form action={removeCpfRestriction} className="boleto-form"><input type="hidden" name="id" value={row.id} />
              <label>Motivo da retirada<input name="reason" required minLength={5} maxLength={500} /></label>
              <button className="button-secondary" type="submit">Retirar da lista</button>
            </form></details>}
        </li>)}</ul>
        {removed.length > 0 && <details className="px-4 pb-4"><summary className="cursor-pointer text-[12px] font-semibold text-muted disclosure-button">{removed.length} retirado(s)</summary>
          <ul className="action-list mt-2">{removed.map((row) => <li key={row.id} className="action-item"><div className="min-w-0"><strong><Link className="table-link" href={`/operador/cpf/${row.cpf}`}>{formatCpf(row.cpf)}</Link></strong><small>{row.reason}</small><small>Retirado em {formatDateTime(row.removed_at!)}: {row.removed_reason}</small></div></li>)}</ul>
        </details>}
      </section>

      <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><ShieldAlert size={15} /></span><div><h2>Incluir CPF</h2><p>Use para fraude confirmada, documento falso ou dívida em aberto com a CredMaisPay. Registre o motivo com fatos.</p></div></div>
        {canEdit ? <form action={addCpfRestriction} className="decision-form">
          <div className="form-field"><label htmlFor="restriction-cpf">CPF</label><input id="restriction-cpf" name="cpf" inputMode="numeric" required minLength={11} maxLength={14} autoComplete="off" /></div>
          <div className="form-field"><label htmlFor="restriction-reason">Motivo</label><textarea id="restriction-reason" name="reason" rows={3} required minLength={5} maxLength={500} /></div>
          <button className="button-primary" type="submit">Incluir na lista</button>
        </form> : <p className="status-explainer">Somente analistas de crédito e administradores alteram a lista.</p>}
      </section>
    </div>
  </div>;
}
