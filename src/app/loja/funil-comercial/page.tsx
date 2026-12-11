import { DataTable } from "@/components/ui/data-table";
import Link from "next/link";
import { commercialParams, conversionPercent } from "@/lib/commercial-reporting";
import { requireStoreCan } from "@/lib/store/context";
import { commercialPeriod, type CommercialFunnel } from "@/components/commercial-reporting-funnel";
import { ModuleExportLink } from "@/components/module-export-link";
import { PageHeader } from "@/components/chronicle/page-header";
import { ErrorNote } from "@/components/ui";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import "./funil.css";
import { StoreCrumb } from "@/components/store/store-crumb";
import type { PerformancePerson } from "@/lib/store/performance-filters";

const STAGES = [["interests", "Interesses"], ["quotes", "Orçamentos"], ["proposals", "Propostas iniciadas"], ["approved", "Aprovadas"], ["sales", "Vendas"]] as const;
const PRESETS = [[7, "Últimos 7 dias"], [30, "Últimos 30 dias"], [90, "Últimos 90 dias"]] as const;

/** Store sales funnel as a report: fixed period filters, one large funnel, conversion by stage and export. */
export default async function FunnelPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { client } = await requireStoreCan(["agenda_ler", "propostas_ler"]);
  const params = commercialParams(await searchParams), period = commercialPeriod(params);
  const [result, members] = await Promise.all([
    client.rpc("commercial_funnel", { p_from: period.from, p_until: period.until, p_store: period.store, p_seller: period.seller }),
    client.rpc("store_reporting_team", { p_report: "funnel" }),
  ]);
  const sellers = (members.data ?? []) as PerformancePerson[];
  const data = result.data as CommercialFunnel | null, failed = Boolean(result.error || members.error);
  const today = todayInBrazil();
  const preset = (days: number) => `/loja/funil-comercial?${new URLSearchParams({ de: todayInBrazil(-days), ate: today, ...(period.seller ? { vendedor: period.seller } : {}), ...(period.store ? { loja: period.store } : {}) })}`;
  const top = Math.max(1, data?.interests ?? 0, data?.quotes ?? 0, data?.proposals ?? 0, data?.approved ?? 0, data?.sales ?? 0);
  const conversion = data ? conversionPercent(data.cohort.sales, data.cohort.interests) : null;
  return <div className="chronicle-page chronicle-queue store-list-page funnel-module">
    <PageHeader title="Funil comercial" lead={<StoreCrumb parent="Solicitações" href="/loja/solicitacoes">Funil comercial</StoreCrumb>}
      description={`Do interesse à venda, de ${period.from.split("-").reverse().join("/")} a ${period.until.split("-").reverse().join("/")} (horário de Brasília).`}
      actions={<ModuleExportLink area="loja" module="funil" params={params} />} />
    <section className="chronicle-widget funnel-filters" aria-label="Filtrar o funil comercial">
      <nav className="funnel-periods" aria-label="Períodos rápidos">{PRESETS.map(([days, label]) => <Link key={days} href={preset(days)} aria-current={period.until === today && period.from === todayInBrazil(-days) ? "true" : undefined}>{label}</Link>)}</nav>
      <form method="get" className="funnel-form">
        {period.store && <input type="hidden" name="loja" value={period.store} />}
        <label className="form-field">Desde<input type="date" name="de" required defaultValue={period.from} /></label>
        <label className="form-field">Até<input type="date" name="ate" required defaultValue={period.until} /></label>
        <label className="form-field">Autoria da proposta ou orçamento<select name="vendedor" defaultValue={period.seller ?? ""}><option value="">Todos autorizados</option>{sellers.map(seller => <option key={seller.user_id} value={seller.user_id}>{seller.name}</option>)}</select></label>
        <button className="chronicle-button" data-primary type="submit">Consultar período</button>
      </form>
    </section>
    {failed || !data ? <ErrorNote retry>Não foi possível calcular o funil. Confira o período e sua permissão.</ErrorNote> : <>
      <dl className="chronicle-widget queue-summary funnel-summary" aria-label="Indicadores do período">
        <div><dt>Vendas efetivadas</dt><dd>{formatCents(Number(data.sales_cents))}</dd><p>{data.sales} venda(s) no período, em valores contratados.</p></div>
        <div><dt>Conversão dos interesses</dt><dd>{conversion === null ? "—" : `${conversion.toLocaleString("pt-BR")}%`}</dd><p>{data.cohort.interests} interesse(s) criados no período viraram {data.cohort.sales} venda(s).</p></div>
      </dl>
      <div className="funnel-workspace">
        <section className="chronicle-widget" aria-labelledby="funnel-activity">
          <div className="chronicle-widget-header"><div><h2 id="funnel-activity">Atividade no período</h2><p>Cada etapa conta seus próprios registros no período. Propostas incluem rascunhos. Aprovações contam a primeira aprovação. Vendas canceladas saem do total.</p></div></div>
          <ol className="funnel-bars">{STAGES.map(([key, label]) => <li key={key}><span>{label}</span><span className="funnel-bar" aria-hidden="true"><i style={{ width: `${data[key] / top * 100}%` }} /></span><strong>{Number(data[key]).toLocaleString("pt-BR")}</strong></li>)}</ol>
          {STAGES.every(([key]) => !data[key]) && <div className="queue-empty"><p>Nenhuma atividade neste período.</p><Link className="chronicle-button" href="/loja/orcamentos">Abrir orçamentos</Link></div>}
        </section>
        <section className="chronicle-widget" aria-labelledby="funnel-cohort">
          <div className="chronicle-widget-header"><div><h2 id="funnel-cohort">Evolução dos interesses</h2><p>Cada interesse criado no período conta uma vez por etapa. A evolução inclui os desdobramentos depois do período.</p></div></div>
          <DataTable caption="Evolução dos interesses criados no período" className="data-table funnel-cohort"><thead><tr><th scope="col">Etapa</th><th scope="col">Interesses</th><th scope="col">% da base</th></tr></thead><tbody>{STAGES.map(([key, label]) => { const rate = conversionPercent(data.cohort[key], data.cohort.interests); return <tr key={key}><th scope="row">{label}</th><td>{data.cohort[key]}</td><td>{rate === null ? "Sem base" : `${rate.toLocaleString("pt-BR")}%`}</td></tr>; })}</tbody></DataTable>
          <p className="form-microcopy">A conversão considera vínculos registrados entre etapas. O filtro de autoria usa os orçamentos do autor selecionado.</p>
        </section>
      </div>
    </>}
    <Link className="chronicle-button funnel-guide" href="/loja/tutorial/funil-comercial">Ver guia do funil</Link>
  </div>;
}
