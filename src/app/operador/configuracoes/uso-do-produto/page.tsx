import Link from "next/link";
import { z } from "zod";
import { AdminAlert, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { loadProductUsage } from "@/lib/operator/product-usage";
import { isPreviewMode } from "@/lib/preview/client";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";
import type { SettingsSearchParams } from "../settings-page-heading";
import { settingsHref } from "../sections";

const PERIODS = ["7", "30", "90"] as const;
const GROUPS = [
  { name: "Solicitações", events: { "application.started": "Iniciadas", "application.submitted": "Primeiro envio", "application.abandoned": "Sem envio em 24 h" } },
  { name: "Análise", events: { "analysis.queued": "Entradas na fila", "analysis.opened": "Análises assumidas", "analysis.decided": "Decisões registradas" } },
  { name: "Vendas e aceite", events: { "sale.completed": "Vendas concluídas", "contract.link_sent": "Links entregues", "contract.accepted": "Contratos aceitos" } },
  { name: "Importações", events: { "import.started": "Iniciadas", "import.completed": "Concluídas", "import.with_errors": "Com erros" } },
  { name: "Pix de quitação no app", events: { "customer.pix_generated": "Códigos Pix gerados", "customer.pix_paid": "Pagamentos confirmados" } },
] as const;
const TIMINGS = { "analysis.decided": "Da fila à decisão", "contract.accepted": "Da aprovação ao aceite" } as const;
const ROLLOUT = { off: "Desligada", pilot: "Em piloto", on: "Todas as unidades" } as const;
const number = new Intl.NumberFormat("pt-BR");
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

export default async function ProductUsagePage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const [{ client }, params, demo] = await Promise.all([requireOperatorPermission("admin"), searchParams, isPreviewMode()]);
  const requestedStore = z.uuid().safeParse(params.loja);
  const storeId = requestedStore.success ? requestedStore.data : null;
  const selectedPeriod = PERIODS.find((value) => value === params.periodo) ?? "30";
  const days = Number(selectedPeriod);
  const period = { from: todayInBrazil(1 - days), to: todayInBrazil() };
  const [stores, usage] = await Promise.all([
    loadOperatorStoreOptions(client, "pilot"),
    demo || (params.loja && !storeId) ? null : loadProductUsage(client, period, storeId),
  ]);
  const invalidStore = Boolean(params.loja && (!storeId || (!stores.error && !stores.data?.some((unit) => unit.id === storeId))));

  return <AdminScreen>
    <AdminHeading eyebrow="Configurações · Indicadores" title="Uso do produto" description="Acompanhe a atividade, os tempos dos fluxos e a adoção por unidade." />
    <AdminPanel title="Filtros" description="Escolha o período e, se necessário, uma unidade específica.">
      <form className="a2-filter-form" method="get">
        <label className="a2-field" htmlFor="usage-period"><span>Período</span>
          <select id="usage-period" name="periodo" defaultValue={selectedPeriod}>{PERIODS.map((value) => <option key={value} value={value}>Últimos {value} dias</option>)}</select>
        </label>
        <label className="a2-field" htmlFor="usage-store"><span>Unidade</span>
          <select id="usage-store" name="loja" defaultValue={invalidStore ? "" : storeId ?? ""} disabled={Boolean(stores.error)}>
            <option value="">Todas as unidades</option>
            {(stores.data ?? []).map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
          </select>
        </label>
        <button className="a2-button is-primary" type="submit">Aplicar filtros</button>
      </form>
      {stores.error && <AdminAlert tone="danger">Não foi possível carregar a lista de unidades.</AdminAlert>}
      {invalidStore && <AdminAlert tone="warning">A unidade informada não está disponível. Escolha uma unidade da lista.</AdminAlert>}
    </AdminPanel>

    {invalidStore ? null : demo ? <AdminEmpty title="Indicadores indisponíveis na prévia" description="Os dados de uso são exibidos quando há eventos reais registrados." />
      : !usage ? <AdminAlert tone="danger">Não foi possível carregar os indicadores. Atualize a página para tentar novamente.</AdminAlert>
        : <>
          <AdminMetrics>
            <AdminMetric label="Solicitações iniciadas" value={number.format(usage.counts["application.started"] ?? 0)} hint={`No período de ${formatDay(period.from)} a ${formatDay(period.to)}`} />
            <AdminMetric label="Análises decididas" value={number.format(usage.counts["analysis.decided"] ?? 0)} hint="Decisões registradas pela equipe" />
            <AdminMetric label="Vendas concluídas" value={number.format(usage.counts["sale.completed"] ?? 0)} hint="No período selecionado" />
            <AdminMetric label="Unidades sem venda recente" value={number.format(usage.inactive_units)} hint="Ativas, sem venda nos 14 dias finais" />
          </AdminMetrics>

          <AdminPanel title="Atividade" description={`Contagens registradas de ${formatDay(period.from)} a ${formatDay(period.to)}. Uma solicitação pode retornar à fila; um contrato pode ser entregue por mais de um canal.`}>
            {Object.keys(usage.counts).length === 0 ? <AdminEmpty title="Nenhuma atividade registrada" description="Não há eventos de uso para os filtros selecionados." />
              : <div className="a2-usage-grid">{GROUPS.map((group) => <section className="a2-usage-group" key={group.name}>
                <h3>{group.name}</h3><dl>{Object.entries(group.events).map(([event, label]) => <div key={event}><dt>{label}</dt><dd>{number.format(usage.counts[event] ?? 0)}</dd></div>)}</dl>
              </section>)}</div>}
          </AdminPanel>

          <div className="a2-two-column">
            <AdminPanel title="Tempo dos fluxos" description="Mediana e limite que cobre 90% dos casos com duração registrada.">
              <dl className="a2-usage-timings">{Object.entries(TIMINGS).map(([event, label]) => {
                const timing = usage.timings[event];
                return <div key={event}><dt>{label}</dt><dd>{timing ? `Mediana ${number.format(timing.p50)} min · 90% em até ${number.format(timing.p90)} min` : "Sem duração registrada"}</dd>{timing && <small>{number.format(timing.samples)} casos medidos</small>}</div>;
              })}</dl>
            </AdminPanel>
            <AdminPanel title="Aceite de contratos" description="Contratos gerados no período e aceitos até o encerramento da medição.">
              <p className="a2-usage-conversion">{usage.contract_counts.offered ? percent.format(usage.contract_counts.accepted / usage.contract_counts.offered) : "—"}</p>
              <p className="a2-muted">{usage.contract_counts.offered ? `${number.format(usage.contract_counts.accepted)} aceitos de ${number.format(usage.contract_counts.offered)} gerados` : "Nenhum contrato elegível no período."}</p>
            </AdminPanel>
          </div>

          {usage.adoption && <AdminPanel title="Adoção de funcionalidades" description="Disponibilidade atual e atividade registrada no período.">
            <div className="a2-usage-adoption"><strong>{ROLLOUT[usage.adoption.rollout]}</strong><span>{number.format(usage.adoption.enabled_units)} unidades habilitadas</span><span>{number.format(usage.adoption.events_units)} unidades com eventos</span>
              <Link className="a2-button" href={settingsHref("funcoes-em-teste")}>Gerenciar disponibilidade</Link>
            </div>
          </AdminPanel>}
        </>}
  </AdminScreen>;
}
