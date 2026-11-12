import { ModalAction } from "@/components/modal-action";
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

  const withOpen = active.filter((row) => openByCpf.has(row.cpf));
  const quiet = active.filter((row) => !openByCpf.has(row.cpf));
  const cardOf = (row: Restriction) => <li key={row.id} className={`watch-card${openByCpf.has(row.cpf) ? " is-hot" : ""}`}>
    <div className="watch-card-top"><Link className="watch-cpf" href={`/operador/cpf/${row.cpf}`}>{formatCpf(row.cpf)}</Link><time dateTime={row.created_at}>desde {formatDateTime(row.created_at)}</time></div>
    <blockquote>{row.reason}</blockquote>
    {(openByCpf.get(row.cpf) ?? []).map((item) => <Link key={item.id} className="watch-open" href={`/operador/solicitacoes/${item.id}`}>Ficha aberta {item.protocol} · conferir antes de decidir</Link>)}
    {canEdit && <ModalAction label="Retirar da lista" title="Retirar CPF da lista" tone="danger">
      <form action={removeCpfRestriction} className="boleto-form"><input type="hidden" name="id" value={row.id} />
        <label>Motivo da retirada<input name="reason" required minLength={5} maxLength={500} /></label>
        <button className="button-secondary" type="submit">Retirar da lista</button>
      </form></ModalAction>}
  </li>;
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Análise de crédito</p><h1>Restrições internas de CPF</h1><p>Lista de vigilância da equipe de crédito. Na análise aparece um aviso; nada é bloqueado automaticamente e a decisão continua humana. As lojas não veem esta lista.</p></div></div>
    {params.salvo && <div className="info-banner" role="status">CPF incluído na lista.</div>}
    {params.removido && <div className="info-banner" role="status">CPF retirado da lista. O histórico fica guardado.</div>}
    {params.erro && <div className="form-error mb-4" role="alert">{MESSAGES[params.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}
    <ul className="board-counts mb-4" aria-label="Resumo"><li><b>{active.length}</b> em vigor</li><li className={withOpen.length ? "is-late" : undefined}><b>{withOpen.length}</b> com ficha aberta</li><li><b>{removed.length}</b> retirados</li></ul>
    <div className="work-layout">
      <div className="watch">
        <form method="get" className="search-form" role="search">
          <label className="screen-reader-only" htmlFor="restriction-search">Buscar CPF</label>
          <input id="restriction-search" name="q" inputMode="numeric" defaultValue={q} placeholder="Buscar por CPF" />
          <button className="button-secondary" type="submit">Buscar</button>
        </form>
        <section aria-labelledby="watch-hot"><div className="watch-head"><h2 id="watch-hot">Com ficha aberta agora</h2><span>Confira antes de aprovar</span></div>
          {withOpen.length ? <ul className="watch-grid">{withOpen.map(cardOf)}</ul> : <p className="board-empty">Nenhum CPF da lista com ficha aberta.</p>}</section>
        <section aria-labelledby="watch-all"><div className="watch-head"><h2 id="watch-all">Em vigor</h2><span>{active.length === 300 ? "Mostrando os 300 últimos; busque pelo CPF para achar os mais antigos" : "Mais recentes primeiro"}</span></div>
          {quiet.length ? <ul className="watch-grid">{quiet.map(cardOf)}</ul> : <p className="board-empty">{active.length ? "Todos os CPFs da lista estão com ficha aberta." : `Nenhum CPF na lista${q ? " para esta busca" : ""}.`}</p>}</section>
      </div>
      <aside className="work-rail" aria-label="Incluir e histórico">
        <section className="panel">
          <div className="form-panel-heading"><span className="form-step"><ShieldAlert size={15} /></span><div><h2>Incluir CPF</h2><p>Para fraude confirmada, documento falso ou dívida em aberto com a CredMaisPay. Registre o motivo com fatos.</p></div></div>
          {canEdit ? <form action={addCpfRestriction} className="decision-form">
            <div className="form-field"><label htmlFor="restriction-cpf">CPF</label><input id="restriction-cpf" name="cpf" inputMode="numeric" required minLength={11} maxLength={14} autoComplete="off" /></div>
            <div className="form-field"><label htmlFor="restriction-reason">Motivo</label><textarea id="restriction-reason" name="reason" rows={3} required minLength={5} maxLength={500} /></div>
            <button className="button-primary" type="submit">Incluir na lista</button>
          </form> : <p className="status-explainer">Somente analistas de crédito e administradores alteram a lista.</p>}
        </section>
        <section className="panel"><h2>Retirados</h2>
          {removed.length ? <ol className="timeline-list">{removed.slice(0, 12).map((row) => <li key={row.id}><Link className="table-link" href={`/operador/cpf/${row.cpf}`}>{formatCpf(row.cpf)}</Link><small>Retirado em {formatDateTime(row.removed_at!)}</small><span>{row.removed_reason}</span></li>)}</ol> : <p className="form-microcopy">Nenhum CPF retirado ainda. O histórico fica guardado aqui.</p>}
        </section>
      </aside>
    </div>
  </div>;
}
