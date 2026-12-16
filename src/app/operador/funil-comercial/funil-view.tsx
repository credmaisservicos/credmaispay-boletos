import Link from "next/link";
import { AdminAlert, AdminEmpty, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { commercialPeriod, conversionPercent, type CommercialFunnel } from "@/lib/commercial-reporting";
import { moduleExportHref } from "@/lib/module-exports";
import { addDays } from "@/lib/ui/dates";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import "./operator-funnel.css";

const STAGES = [
  ["interests", "Interesses"],
  ["quotes", "Orçamentos"],
  ["proposals", "Propostas iniciadas"],
  ["approved", "Aprovadas"],
  ["sales", "Vendas"],
] as const;

type Props = {
  params: Record<string, string | undefined>;
  data: CommercialFunnel | null;
  failed: boolean;
  stores: { id: string; name: string }[];
  sellers: { id: string; name: string }[];
};

export function OperatorFunnelView({ params, data, failed, stores, sellers }: Props) {
  const period = commercialPeriod(params);
  const today = todayInBrazil();
  const filters = new URLSearchParams(Object.entries({ loja: period.store ?? "", vendedor: period.seller ?? "" }).filter(([, value]) => value));
  const presets = [
    ["Este mês", `${today.slice(0, 7)}-01`, today],
    ["7 dias", addDays(today, -6), today],
    ["30 dias", addDays(today, -29), today],
  ] as const;
  const presetHref = (from: string, until: string) => {
    const query = new URLSearchParams(filters);
    query.set("de", from);
    query.set("ate", until);
    return `/operador/funil-comercial?${query}`;
  };
  const exportHref = moduleExportHref("operador", "funil", params);
  const maxActivity = data ? Math.max(1, ...STAGES.map(([key]) => data[key])) : 1;
  const noActivity = data && STAGES.every(([key]) => data[key] === 0 && data.cohort[key] === 0);

  return <AdminScreen>
    <AdminHeading
      eyebrow="Comercial"
      title="Funil comercial"
      description={`Atividade e conversão entre ${period.from} e ${period.until}.`}
      actions={<a className="a2-button is-secondary" href={exportHref}>Exportar CSV</a>}
    />

    <AdminPanel title="Período e filtros">
      <nav className="a2-funnel-presets" aria-label="Períodos rápidos">
        {presets.map(([label, from, until]) => <Link key={label} href={presetHref(from, until)} className="a2-button is-secondary" aria-current={period.from === from && period.until === until ? "page" : undefined}>{label}</Link>)}
      </nav>
      <form method="get" className="a2-funnel-filters">
        <label className="a2-field">De<input type="date" name="de" required defaultValue={period.from} /></label>
        <label className="a2-field">Até<input type="date" name="ate" required defaultValue={period.until} /></label>
        <label className="a2-field">Loja<select name="loja" defaultValue={period.store ?? ""}><option value="">Todas autorizadas</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
        <label className="a2-field">Vendedor<select name="vendedor" defaultValue={period.seller ?? ""}><option value="">Todos autorizados</option>{sellers.map((seller) => <option key={seller.id} value={seller.id}>{seller.name}</option>)}</select></label>
        <button className="a2-button is-primary" type="submit">Aplicar filtros</button>
      </form>
    </AdminPanel>

    {failed || !data ? <AdminAlert tone="danger">Não foi possível carregar o funil. Tente novamente ou revise o período selecionado.</AdminAlert> : <>
      <AdminPanel className="a2-funnel-sales">
        <div><span>Vendas efetivadas no período</span><strong>{formatCents(Number(data.sales_cents))}</strong></div>
        <p>{data.sales.toLocaleString("pt-BR")} venda(s). O valor corresponde às vendas efetivadas, não aos recebimentos ou ao saldo de caixa.</p>
      </AdminPanel>

      {noActivity ? <AdminEmpty title="Nenhuma atividade neste período" description="Amplie o período ou consulte as lojas para verificar se há vendas." action={<Link className="a2-button is-secondary" href="/operador/lojas">Consultar lojas</Link>} /> : <div className="a2-funnel-columns">
        <AdminPanel title="Atividade no período" description="Contagem de registros distintos por etapa, dentro do período escolhido.">
          <ul className="a2-funnel-bars">{STAGES.map(([key, label]) => <li key={key}>
            <span>{label}</span><span className="a2-funnel-track"><i style={{ width: `${data[key] / maxActivity * 100}%` }} /></span><strong>{data[key].toLocaleString("pt-BR")}</strong>
          </li>)}</ul>
        </AdminPanel>

        <AdminPanel title="Conversão dos interesses" description={`${data.cohort.interests.toLocaleString("pt-BR")} interesse(s) criado(s) no período, acompanhados até hoje.`}>
          <ul className="a2-funnel-bars a2-funnel-conversion">{STAGES.map(([key, label]) => {
            const value = data.cohort[key];
            const rate = conversionPercent(value, data.cohort.interests);
            return <li key={key}>
              <span>{label}</span><span className="a2-funnel-track"><i style={{ width: `${rate ?? 0}%` }} /></span><strong>{rate === null ? "—" : `${rate.toLocaleString("pt-BR")}%`}</strong><small>{value.toLocaleString("pt-BR")} de {data.cohort.interests.toLocaleString("pt-BR")}</small>
            </li>;
          })}</ul>
        </AdminPanel>
      </div>}

      <details className="a2-panel a2-funnel-method">
        <summary>Como os números são calculados</summary>
        <p>Interesses, orçamentos e propostas usam a data de criação; propostas incluem rascunhos. Aprovações usam o primeiro registro por proposta. Vendas usam a data de efetivação e excluem cancelamentos.</p>
        <p>A conversão acompanha os interesses criados no período até a consulta, mesmo quando avançam depois. Cada interesse conta uma vez por etapa. Sem vínculo explícito entre os registros, não há atribuição. O filtro de vendedor considera a autoria do orçamento.</p>
      </details>
    </>}
  </AdminScreen>;
}
