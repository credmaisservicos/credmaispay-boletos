import Link from "next/link";
import { ModuleExportLink } from "@/components/module-export-link";
import { CountUp } from "@/components/operator/count-up";
import { commercialPeriod, type CommercialFunnel } from "@/components/commercial-reporting-funnel";
import { ErrorNote } from "@/components/ui";
import { conversionPercent } from "@/lib/commercial-reporting";
import { addDays } from "@/lib/ui/dates";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import "./funil.css";

const STAGES = [["interests", "Interesses"], ["quotes", "Orçamentos"], ["proposals", "Propostas iniciadas"], ["approved", "Aprovadas"], ["sales", "Vendas"]] as const;

/** Operator report of the commercial funnel: period presets, activity bars and the cohort conversion. Same RPC and rules as the store view. */
export function OperatorFunnelView({ params, data, failed, stores, sellers }: { params: Record<string, string | undefined>; data: CommercialFunnel | null; failed: boolean; stores: { id: string; name: string }[]; sellers: { id: string; name: string }[] }) {
  const period = commercialPeriod(params);
  const today = todayInBrazil();
  const keep = new URLSearchParams(Object.entries({ loja: period.store ?? "", vendedor: period.seller ?? "" }).filter(([, value]) => value));
  const preset = (from: string, until: string) => { const search = new URLSearchParams(keep); search.set("de", from); search.set("ate", until); return `/operador/funil-comercial?${search}`; };
  const presets = [["Este mês", `${today.slice(0, 7)}-01`, today], ["Últimos 7 dias", addDays(today, -6), today], ["Últimos 30 dias", addDays(today, -29), today]] as const;
  const max = data ? Math.max(1, ...STAGES.map(([key]) => data[key])) : 1;
  const empty = Boolean(data) && STAGES.every(([key]) => data![key] === 0 && data!.cohort[key] === 0);

  return <div className="page-content ob-page fn-page">
    <header className="ob-hello">
      <div><p>Comercial · {period.from} a {period.until}</p><h1>Funil comercial</h1></div>
      <div className="ob-acts"><ModuleExportLink area="operador" module="funil" params={params} /></div>
    </header>

    <form method="get" className="ob-card fn-period" aria-label="Período e filtros">
      <div className="fn-presets ob-chips" role="group" aria-label="Períodos prontos">{presets.map(([label, from, until]) => <Link key={label} className="ob-chip" href={preset(from, until)} aria-current={period.from === from && period.until === until ? "page" : undefined}>{label}</Link>)}</div>
      <label className="fn-field">Desde<input type="date" name="de" required defaultValue={period.from} /></label>
      <label className="fn-field">Até<input type="date" name="ate" required defaultValue={period.until} /></label>
      <label className="fn-field">Loja<select name="loja" defaultValue={period.store ?? ""}><option value="">Todas autorizadas</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
      <label className="fn-field">Autoria da proposta / orçamento<select name="vendedor" defaultValue={period.seller ?? ""}><option value="">Todos autorizados</option>{sellers.map((seller) => <option key={seller.id} value={seller.id}>{seller.name}</option>)}</select></label>
      <button className="ob-btn is-dark" type="submit">Consultar</button>
    </form>

    {failed || !data ? <ErrorNote retry>Não foi possível calcular o funil. Confira o período e sua permissão.</ErrorNote> : <>
      <section className="ob-card ob-dark fn-sales om-rise" aria-label="Vendas efetivadas">
        <div><span className="ob-label">Valor das vendas efetivadas</span><strong className="ob-big"><CountUp value={Number(data.sales_cents)} format="brl" /></strong></div>
        <p className="ob-quiet">{data.sales} venda(s) no período. Soma só vendas reais; não representa recebimentos nem saldo de caixa.</p>
      </section>
      {empty && <div className="ob-ghost fn-empty"><span>Nenhuma atividade neste período. Interesses, orçamentos e propostas nascem nas lojas; experimente um período maior ou veja se as lojas já estão vendendo.</span><Link className="ob-chip" href="/operador/lojas">Ver lojas</Link></div>}
      <div className="fn-grid">
        <section className="ob-card" aria-labelledby="fn-activity-title">
          <div className="ob-head"><div><h2 id="fn-activity-title">Atividade no período</h2><p>Datas locais de Brasília, inclusive. Cada linha conta entidades distintas: não são o mesmo grupo de interesses.</p></div></div>
          <ul className="fn-bars">{STAGES.map(([key, label]) => <li key={key}><span>{label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${data[key] / max * 100}%` }} /></span><b><CountUp value={data[key]} /></b></li>)}</ul>
        </section>
        <section className="ob-card" aria-labelledby="fn-cohort-title">
          <div className="ob-head"><div><h2 id="fn-cohort-title">Evolução dos interesses criados no período</h2><p>Base: {data.cohort.interests} interesse(s) criado(s) no período, acompanhados até a consulta, inclusive depois do período.</p></div></div>
          <ul className="fn-bars is-cohort">{STAGES.map(([key, label]) => { const rate = conversionPercent(data.cohort[key], data.cohort.interests); return <li key={key}><span>{label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${rate ?? 0}%` }} /></span><b>{rate === null ? "Sem base" : `${rate.toLocaleString("pt-BR")}%`}</b><small>{data.cohort[key]} de {data.cohort.interests} interesses</small></li>; })}</ul>
        </section>
      </div>
      <details className="ob-card fn-rules"><summary>Como cada número é contado</summary>
        <p>Interesses e orçamentos usam a data de criação; propostas incluem rascunhos e usam a criação; aprovadas usam a primeira aprovação registrada, uma por proposta; vendas usam a efetivação e excluem canceladas.</p>
        <p>Cada interesse conta uma vez por etapa, mesmo com vários orçamentos. Sem vínculo explícito, a conversão não é atribuída. O filtro de autoria limita interesses aos que possuem orçamento daquele autor; não atribui interesse novo sem autor. Valor total de vendas: {formatCents(Number(data.sales_cents))}.</p>
      </details>
    </>}
  </div>;
}
