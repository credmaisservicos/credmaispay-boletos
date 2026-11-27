import Link from "next/link";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import { Gift } from "lucide-react";
import { setReferralStatus } from "@/app/actions/referrals";
import { ErrorNote } from "@/components/ui";
import { CountUp } from "@/components/operator/count-up";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { fullCpfExportHref } from "@/lib/auth/step-up-target";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { REFERRAL_FILTERS as FILTERS, REFERRAL_STATUS as STATUS, referralFilter, type ReferralResult } from "@/lib/operator/referrals";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import "./indicacoes.css";

const PAGE = 50;

/** "Indique e ganhe": referrals from the customer app, and the benefit the operator grants outside the system. */
export default async function OperatorReferralsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; pagina?: string; erro?: string; salvo?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const filter = referralFilter(params.filtro);
  const page = positivePage(params.pagina);
  const { data, error } = await client.rpc("operator_referrals", { p_status: filter === "todas" ? null : filter, p_page: page });
  const result = (data ?? { counts: {}, total: 0, rows: [] }) as ReferralResult;
  const canGrant = operatorCan(membership.operator_role, "finance");
  const canConfigure = operatorCan(membership.operator_role, "admin");
  const hrefFor = (next: { filtro?: string; pagina?: number }) => `/operador/indicacoes?filtro=${next.filtro ?? filter}${next.pagina && next.pagina > 1 ? `&pagina=${next.pagina}` : ""}`;
  const exportHref = `/operador/indicacoes/exportar?filtro=${filter}&pagina=${page}`;

  const count = (key: string) => Number(result.counts[key] ?? 0);
  const step = (key: (typeof FILTERS)[number], title: string, hint: string) => <Link key={key} href={hrefFor({ filtro: key })} aria-current={filter === key ? "page" : undefined} className={`ob-card ir-step${key === "qualificada" && count(key) ? " is-hot" : ""}`}>
    <small>{title}</small><span className="ob-big"><CountUp value={count(key)} /></span><span className="ob-quiet">{hint}</span></Link>;

  return <div className="page-content ob-page ir-page">
    <header className="ob-hello">
      <div><p>Clientes que indicaram amigos pelo app. A indicação vale quando o indicado faz a primeira compra no crediário; depois de dar o benefício, marque aqui.</p><h1>Indique e ganhe</h1></div>
      <div className="ob-acts">
        {!error && <a className="ob-btn" href={exportHref}>Exportar esta página</a>}
        {!error && operatorCan(membership.operator_role, "credit") && <a className="ob-btn" href={fullCpfExportHref(exportHref)}>CSV com CPF completo</a>}
      </div>
    </header>
    <OperatorRelatedNav current="indicacoes" role={membership.operator_role} />
    {params.erro && <ErrorNote>Não foi possível atualizar a indicação. Só indicações que já viraram compra podem receber o benefício.</ErrorNote>}
    {params.salvo === "recompensada" && <div className="info-banner" role="status">Benefício marcado como concedido.</div>}
    {params.salvo === "cancelada" && <div className="info-banner" role="status">Indicação cancelada.</div>}
    {error && <ErrorNote retry>Não foi possível carregar as indicações.</ErrorNote>}

    <nav className="ir-funnel om-stagger" aria-label="Funil das indicações">
      {step("pendente", "1. Indicados", "esperando a primeira compra")}
      {step("qualificada", "2. Viraram compra", "dê o benefício")}
      {step("recompensada", "3. Benefício dado", "ciclo concluído")}
      {step("cancelada", "Canceladas", "não contam")}
    </nav>

    <section className="ob-card" aria-labelledby="ir-list-title">
      <div className="ob-head"><div><h2 id="ir-list-title">{filter === "todas" ? "Todas as indicações" : STATUS[filter].label}</h2><p>{error ? "Contagem indisponível" : `${Number(result.total)} indicação(ões) neste filtro`}</p></div>
        <nav className="ob-chips" aria-label="Filtros">{FILTERS.map((key) => <Link key={key} className="ob-chip" href={hrefFor({ filtro: key })} aria-current={filter === key ? "true" : undefined}>{key === "todas" ? "Todas" : STATUS[key].label}</Link>)}</nav></div>
      {!error && result.rows.length === 0 && <div className="ob-ghost"><Gift size={20} aria-hidden="true" />{filter === "qualificada" ? "Nenhuma indicação esperando benefício. Quando um indicado comprar, ela aparece aqui para você marcar o benefício." : "Nenhuma indicação neste filtro. Os clientes indicam amigos pelo app."}{canConfigure && <Link className="ob-chip" href="/operador/configuracoes/indicacoes">Configurar benefício</Link>}</div>}
      {result.rows.length > 0 && <ul className="ir-list om-stagger">{result.rows.map((row) => {
        const status = STATUS[row.status] ?? { label: row.status, tone: "status-review" };
        return <li key={row.id}>
          <div className="ir-who"><strong>{row.referrer_name}</strong><small>CPF {formatCpf(row.referrer_cpf)} · código {row.code}</small></div>
          <div className="ir-ref"><small>Indicou</small>{row.application_id ? <Link className="row-title" href={`/operador/solicitacoes/${row.application_id}`}>{row.referred_name}</Link> : <strong>{row.referred_name}</strong>}<Link className="table-link" href={`/operador/lojas/${row.store_id}`}>{row.store}</Link></div>
          <div className="ir-state"><span className={`status-pill ${status.tone}`}>{status.label}</span>{row.note && <small>{row.note}</small>}
            <small>Ficha {formatDateTime(row.created_at)}</small>{row.qualified_at && <small>Compra que qualificou · {formatDateTime(row.qualified_at)}{row.application_id && <> · <Link className="table-link" href={`/operador/solicitacoes/${row.application_id}`}>Conferir ficha</Link></>}</small>}{row.rewarded_at && <small>Benefício {formatDateTime(row.rewarded_at)}{row.rewarded_by ? ` por ${row.rewarded_by}` : ""}</small>}{row.cancelled_at && <small>Cancelada {formatDateTime(row.cancelled_at)}</small>}</div>
          <div className="ir-act">{canGrant && (row.status === "qualificada" || row.status === "pendente") && <details><summary className="ob-chip is-on">{row.status === "qualificada" ? "Marcar benefício concedido" : "Cancelar"}</summary>
            <form action={setReferralStatus} className="ir-form">
              <input type="hidden" name="id" value={row.id} /><input type="hidden" name="filtro" value={filter} />
              {row.status === "qualificada" && <p className="form-microcopy">Registre depois de conceder o benefício fora do painel.</p>}
              <label className="screen-reader-only" htmlFor={`ir-note-${row.id}`}>Observação</label><input id={`ir-note-${row.id}`} name="note" maxLength={300} placeholder="Observação (opcional)" />
              {row.status === "qualificada" && <button className="ob-btn is-dark" type="submit" name="status" value="recompensada">Confirmar: benefício dado a {row.referrer_name.split(" ")[0]}</button>}
              <button className="ob-btn" type="submit" name="status" value="cancelada">Cancelar indicação</button>
            </form></details>}</div>
        </li>;
      })}</ul>}
      <ListPagination page={page} count={Number(result.total)} pageSize={PAGE} href={(n) => hrefFor({ pagina: n })} label="Páginas" />
    </section>
  </div>;
}
