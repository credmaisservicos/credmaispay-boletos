import Link from "next/link";
import { commercialParams, conversionPercent } from "@/lib/commercial-reporting";
import { requireStoreCan } from "@/lib/store/context";
import { commercialPeriod, type CommercialFunnel } from "@/components/commercial-reporting-funnel";
import { ModuleExportLink } from "@/components/module-export-link";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import "./funil.css";
import { StoreCrumb } from "@/components/store/store-crumb";

const STAGES = [["interests", "Interesses"], ["quotes", "Orçamentos"], ["proposals", "Propostas iniciadas"], ["approved", "Aprovadas"], ["sales", "Vendas"]] as const;
const PRESETS = [[7, "Últimos 7 dias"], [30, "Últimos 30 dias"], [90, "Últimos 90 dias"]] as const;

/** Store sales funnel as a report: fixed period filters, one large funnel, conversion by stage and export. */
export default async function FunnelPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { client, storeId } = await requireStoreCan("vender");
  const params = commercialParams(await searchParams), period = commercialPeriod(params);
  const [result, members] = await Promise.all([
    client.rpc("commercial_funnel", { p_from: period.from, p_until: period.until, p_store: period.store, p_seller: period.seller }),
    client.from("user_memberships").select("user_id,display_name,store_id").eq("store_id", storeId).eq("active", true),
  ]);
  const sellers = (members.data ?? []).filter(member => !period.store || member.store_id === period.store).map(member => ({ id: member.user_id, name: member.display_name ?? `Pessoa ${member.user_id.slice(0, 8)}` }));
  const data = result.data as CommercialFunnel | null, failed = Boolean(result.error || members.error);
  const today = todayInBrazil();
  const preset = (days: number) => `/loja/funil-comercial?${new URLSearchParams({ de: todayInBrazil(-days), ate: today, ...(period.seller ? { vendedor: period.seller } : {}), ...(period.store ? { loja: period.store } : {}) })}`;
  const top = Math.max(1, data?.interests ?? 0, data?.quotes ?? 0, data?.proposals ?? 0, data?.approved ?? 0, data?.sales ?? 0);
  return <div className="page-content store-list-page ob-page lv-page fn-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Solicitações" href="/loja/solicitacoes">Funil comercial</StoreCrumb><h1>Funil comercial</h1><p>Do interesse à venda, de {period.from.split("-").reverse().join("/")} a {period.until.split("-").reverse().join("/")} (datas de Brasília, inclusive).</p></div><div className="ob-acts"><ModuleExportLink area="loja" module="funil" params={params} /></div></header>
    <section className="ob-card fn-filters om-rise"><nav className="ob-chips" aria-label="Períodos rápidos">{PRESETS.map(([days, label]) => <Link key={days} className="ob-chip" href={preset(days)} aria-current={period.until === today && period.from === todayInBrazil(-days) ? "true" : undefined}>{label}</Link>)}</nav>
      <form method="get" className="fn-form">
        {period.store && <input type="hidden" name="loja" value={period.store} />}
        <label className="form-field">Desde<input type="date" name="de" required defaultValue={period.from} /></label>
        <label className="form-field">Até<input type="date" name="ate" required defaultValue={period.until} /></label>
        <label className="form-field">Autoria da proposta / orçamento<select name="vendedor" defaultValue={period.seller ?? ""}><option value="">Todos autorizados</option>{sellers.map(seller => <option key={seller.id} value={seller.id}>{seller.name}</option>)}</select></label>
        <button className="ob-btn is-dark" type="submit">Consultar período</button>
      </form></section>
    {failed || !data ? <ErrorNote retry>Não foi possível calcular o funil. Confira o período e sua permissão.</ErrorNote> : <>
      <div className="ob-grid fn-kpis om-stagger">
        <section className="ob-card ob-dark"><div className="ob-head"><h2>Vendas efetivadas</h2></div><div className="ob-kpi"><div><strong className="ob-big">{formatCents(Number(data.sales_cents))}</strong><small>{data.sales} venda(s) no período. Não representa recebimentos nem saldo de caixa.</small></div></div></section>
        <section className="ob-card"><div className="ob-head"><h2>Conversão dos interesses</h2></div><div className="ob-kpi"><div><strong className="ob-big">{(() => { const rate = conversionPercent(data.cohort.sales, data.cohort.interests); return rate === null ? "—" : <CountUp value={rate} format="percent" />; })()}</strong><small>{data.cohort.interests} interesse(s) criados no período viraram {data.cohort.sales} venda(s)</small></div></div></section>
      </div>
      <section className="ob-card"><div className="ob-head"><div><h2>Atividade no período</h2><p>Entidades distintas: não são o mesmo grupo de interesses. Propostas incluem rascunhos; aprovadas usam a primeira aprovação; vendas excluem canceladas.</p></div></div>
        <ol className="fn-funnel">{STAGES.map(([key, label], index) => { const previous = index ? data[STAGES[index - 1][0]] : null, step = previous === null ? null : conversionPercent(data[key], previous); return <li key={key}><span>{label}{step !== null && <small className="fn-step">{step.toLocaleString("pt-BR")}% da etapa anterior</small>}</span><span className="ob-track fn-shape" aria-hidden="true"><i className="om-grow" style={{ width: `${data[key] / top * 100}%`, animationDelay: `${index * 90}ms` }} /></span><b><CountUp value={Number(data[key])} /></b></li>; })}</ol>
        {STAGES.every(([key]) => !data[key]) && <div className="ob-ghost"><p>Nenhuma atividade neste período. Consulte outro intervalo ou acompanhe os orçamentos da loja.</p><div className="ob-acts"><Link className="ob-btn" href="/loja/orcamentos">Abrir orçamentos</Link><Link className="row-subtle-link inline-flex min-h-11 items-center" href="/loja/tutorial/funil-comercial">Ver guia do funil</Link></div></div>}</section>
      <section className="ob-card"><div className="ob-head"><div><h2>Evolução dos interesses criados no período</h2><p>Cada interesse conta uma vez por etapa, mesmo com vários orçamentos. Sem vínculo explícito, a conversão não é atribuída. A evolução é acumulada até a consulta, inclusive depois do período.</p></div></div>
        <table className="data-table fn-cohort"><thead><tr><th scope="col">Etapa</th><th scope="col">Interesses</th><th scope="col">% da base</th></tr></thead><tbody>{STAGES.map(([key, label]) => { const rate = conversionPercent(data.cohort[key], data.cohort.interests); return <tr key={key}><th scope="row">{label}</th><td>{data.cohort[key]}</td><td>{rate === null ? "Sem base" : `${rate.toLocaleString("pt-BR")}%`}</td></tr>; })}</tbody></table>
        <p className="ob-quiet">O filtro de autoria inclui interesses com orçamento do autor selecionado, conforme o acesso da loja.</p></section>
    </>}
  </div>;
}
