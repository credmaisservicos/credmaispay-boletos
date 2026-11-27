import Link from "next/link";
import { z } from "zod";
import { requireOperatorPermission } from "@/lib/operator/context";
import { loadProductUsage } from "@/lib/operator/product-usage";
import { isPreviewMode } from "@/lib/preview/client";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { settingsHref } from "../sections";

const periods = ["7", "30", "90"] as const;
const groups = [
  { name: "Solicitações", events: { "application.started": "Iniciadas", "application.submitted": "Primeiro envio", "application.abandoned": "Sem envio em 24 h" } },
  { name: "Análise", events: { "analysis.queued": "Entradas na fila", "analysis.opened": "Análises assumidas", "analysis.decided": "Decisões registradas" } },
  { name: "Vendas e aceite", events: { "sale.completed": "Vendas concluídas", "contract.link_sent": "Entregas de link confirmadas", "contract.accepted": "Contratos aceitos" } },
  { name: "Importações", events: { "import.started": "Iniciadas", "import.completed": "Concluídas", "import.with_errors": "Com erros" } },
  { name: "Pix de quitação no app", events: { "customer.pix_generated": "Códigos Pix gerados", "customer.pix_paid": "Pagamentos confirmados" } },
] as const;
const timingLabels = { "analysis.decided": "Da fila à decisão", "contract.accepted": "Da aprovação ao aceite" } as const;
const rolloutLabels = { off: "Desligada", pilot: "Em piloto", on: "Todas as unidades" } as const;
const number = new Intl.NumberFormat("pt-BR");
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

export default async function ProductUsagePage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const [{ client }, params, demo] = await Promise.all([requireOperatorPermission("admin"), searchParams, isPreviewMode()]);
  const requested = z.uuid().safeParse(params.loja);
  const storeId = requested.success ? requested.data : null;
  const days = Number(periods.find(value => value === params.periodo) ?? "30");
  const period = { from: todayInBrazil(1 - days), to: todayInBrazil() };
  const [stores, usage] = await Promise.all([
    loadOperatorStoreOptions(client, "pilot"),
    demo || (params.loja && !storeId) ? null : loadProductUsage(client, period, storeId),
  ]);
  const unitNotFound = Boolean(params.loja && (!storeId || (!stores.error && !stores.data?.some(unit => unit.id === storeId))));

  return <div className="grid gap-4">
    <SettingsPageHeading section="uso-do-produto" />
    <form className="detail-card flex flex-wrap items-end gap-3" method="get">
      <div className="form-field"><label htmlFor="usage-period">Período</label>
        <select id="usage-period" name="periodo" defaultValue={days}>{periods.map(period => <option key={period} value={period}>Últimos {period} dias</option>)}</select>
      </div>
      <div className="form-field min-w-0"><label htmlFor="usage-unit">Unidade ativa</label>
        <select id="usage-unit" name="loja" defaultValue={unitNotFound ? "" : storeId ?? ""} disabled={Boolean(stores.error)}>
          <option value="">Todas as unidades</option>
          {(stores.data ?? []).map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select>
      </div>
      <button className="button-primary" type="submit">Aplicar filtros</button>
    </form>
    {stores.error && <p className="form-error" role="alert">Não foi possível carregar o filtro de unidades.</p>}
    {unitNotFound ? <p className="form-error" role="alert">Escolha uma unidade ativa na lista.</p>
      : demo ? <p className="status-explainer">Os indicadores de uso aparecem quando há dados do piloto.</p>
        : !usage ? <p className="form-error" role="alert">Não foi possível carregar os indicadores. Tente novamente.</p>
          : <>
            <section className="detail-card" aria-label="Atividade durante o período">
              <h2>Atividade de {formatDay(period.from)} a {formatDay(period.to)}</h2>
              <p className="status-explainer">Contagens no período. Uma solicitação pode voltar à fila e um contrato pode ter entregas por mais de um canal. A solicitação sem envio conta ao completar 24 h. Um envio posterior entra no dia em que foi feito.</p>
              {Object.keys(usage.counts).length === 0 ? <p>Nenhum evento da medição de uso neste período.</p>
                : <div className="grid gap-4 sm:grid-cols-2">
                  {groups.map(group => <div key={group.name}>
                    <h3 className="font-semibold">{group.name}</h3>
                    <dl>{Object.entries(group.events).map(([event, label]) => <div key={event} className="flex justify-between gap-3 py-1">
                      <dt>{label}</dt><dd className="tabular-nums">{number.format(usage.counts[event] ?? 0)}</dd>
                    </div>)}</dl>
                  </div>)}
                </div>}
            </section>
            <section className="detail-card" aria-label="Tempos dos fluxos">
              <h2>Tempos dos fluxos</h2>
              <dl className="grid gap-3 pt-2 sm:grid-cols-2">
                {Object.entries(timingLabels).map(([event, label]) => {
                  const timing = usage.timings[event];
                  return <div key={event}><dt className="font-semibold">{label}</dt>
                    <dd>{timing ? `Mediana ${number.format(timing.p50)} min · 90% em até ${number.format(timing.p90)} min` : "Sem duração registrada"}</dd>
                    {timing && <dd className="status-explainer">{number.format(timing.samples)} com duração registrada</dd>}
                  </div>;
                })}
              </dl>
            </section>
            <section className="detail-card" aria-label="Aceites e atividade das unidades">
              <h2>Aceites e atividade das unidades</h2>
              <dl className="grid gap-3 pt-2 sm:grid-cols-2">
                <div><dt className="font-semibold">Contratos gerados no período e aceitos até o fim</dt>
                  <dd>{usage.contract_counts.offered ? `${percent.format(usage.contract_counts.accepted / usage.contract_counts.offered)} (${number.format(usage.contract_counts.accepted)} de ${number.format(usage.contract_counts.offered)})` : "Nenhum contrato elegível"}</dd>
                </div>
                <div><dt className="font-semibold">Unidades ativas sem venda nos 14 dias até o fim do período</dt>
                  <dd className="tabular-nums">{number.format(usage.inactive_units)}</dd>
                </div>
              </dl>
            </section>
            {usage.adoption && <section className="detail-card" aria-label="Medição de uso">
              <h2>Medição de uso</h2>
              <p>{rolloutLabels[usage.adoption.rollout]} · {number.format(usage.adoption.enabled_units)} unidades habilitadas agora · {number.format(usage.adoption.events_units)} com eventos no período</p>
              <Link className="table-link" href={settingsHref("funcoes-em-teste")}>Gerenciar disponibilidade</Link>
            </section>}
          </>}
  </div>;
}
