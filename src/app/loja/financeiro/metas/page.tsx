import { ModalAction } from "@/components/modal-action";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import { ErrorNote } from "@/components/ui";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { loadUnitGoals, readGoalMonth } from "@/lib/store/unit-goals";
import { formatCents, formatMonth, todayInBrazil } from "@/lib/ui/labels";
import { UnitGoalForm } from "./unit-goal-form";
import "@/components/store/store-extras.css";

const percentage = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });

export default async function StoreUnitGoalsPage({ searchParams }: { searchParams: Promise<{ mes?: string; salvo?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStoreCan("financeiro_ler");
  const params = await searchParams;
  const period = readGoalMonth(params.mes, todayInBrazil());
  const data = await loadUnitGoals(client, period);
  const canEdit = membership.role === "store_admin" && period.month >= period.current && !await isPreviewMode();
  const approval = data && data.decided > 0 ? data.approved / data.decided : null;
  return <div className="chronicle-page finance-module store-list-page">
    <FinanceHeading chronicle title="Metas da unidade" description={storeName} backHref="/loja/financeiro" />
    <section className="chronicle-widget" aria-labelledby="unit-goals-title">
      <div className="chronicle-widget-header"><h2 id="unit-goals-title">{period.valid ? formatMonth(period.day) : "Competência"}</h2></div>
      <form method="get" action="/loja/financeiro/metas" className="store-filter-grid">
        <label className="store-filter-field">Mês<input type="month" name="mes" defaultValue={period.month} required /></label>
        <div className="inline-actions"><button className="button-secondary" type="submit">Consultar metas</button></div>
      </form>
      {params.salvo === "1" && <p className="info-banner" role="status">Metas salvas.</p>}
      {!period.valid ? <ErrorNote>Escolha um mês válido.</ErrorNote>
        : !data ? <ErrorNote retry>Não foi possível confirmar as metas da unidade.</ErrorNote> : <>
          <FinanceSummary label="Vendas e aprovação da unidade" metrics={[
            { label: "Vendas no crediário", value: formatCents(data.sales_cents), detail: data.target_sales_cents === null ? "Sem meta de vendas"
              : `Meta de ${formatCents(data.target_sales_cents)}${data.sales_cents >= data.target_sales_cents ? " · alcançada" : ""}` },
            { label: "Aprovação", value: approval === null ? "Sem decisões finais" : percentage.format(approval), detail: data.target_approval_bps === null ? "Sem meta de aprovação"
              : `Meta de ${percentage.format(data.target_approval_bps / 10000)}${approval !== null && approval >= data.target_approval_bps / 10000 ? " · alcançada" : ""}` },
          ]} />
          <p className="ob-quiet">{data.approved} aprovada(s) em {data.decided} decisão(ões) final(is) registrada(s) no mês.</p>
          {canEdit && <div><ModalAction
            key={`${storeId}:${period.month}:${data.target_sales_cents}:${data.target_approval_bps}`}
            label="Editar metas" subtitle={formatMonth(period.day)} triggerClassName="chronicle-button">
            <p className="form-microcopy">Deixe o campo em branco para retirar a meta correspondente.</p>
            <UnitGoalForm storeId={storeId} month={period.month} sales={data.target_sales_cents} approval={data.target_approval_bps} />
          </ModalAction></div>}
        </>}
    </section>
  </div>;
}
