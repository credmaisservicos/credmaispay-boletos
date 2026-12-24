import Link from "next/link";
import { setOperationGoal } from "@/app/actions/wave3";
import { Icon } from "@/components/op/icon";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { operatorMonthRange } from "@/lib/operator-modules";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { ClosingReconciliation } from "./closing-reconciliation";
import { AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminTable } from "@/components/operator/admin-ui";

type Closing = {
  installments_cents: number;
  entries_cents: number;
  agreements_cents: number;
  payouts_generated_cents: number;
  payouts_completed_cents: number;
  fees_cents: number;
  late_charges_cents: number;
  installments_count: number;
};
type StoreResult = {
  store_id: string;
  name: string;
  received_cents: number;
  payouts_cents: number;
  commission_cents: number;
  fees_cents: number;
  result_cents: number;
};

export default async function MonthlyClosingPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string; erro?: string; conferencia?: string; registros?: string; pagina_conferencia?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const isAdmin = operatorCan(membership.operator_role, "admin");
  const params = await searchParams;
  const current = todayInBrazil().slice(0, 7);
  const month = params.mes && operatorMonthRange(params.mes) && params.mes <= current ? params.mes : current;
  const [{ data, error }, { data: byStore, error: storesError }, { data: goalRow }] = await Promise.all([
    client.rpc("monthly_closing", { p_month: `${month}-01` }),
    client.rpc("monthly_closing_by_store", { p_month: `${month}-01` }),
    isAdmin
      ? client.from("platform_settings").select("operation_goal_cents").eq("singleton", true).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const closing = error ? null : (data as Closing | null);
  const stores = storesError || !Array.isArray(byStore) ? null : (byStore as StoreResult[]);
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-15T12:00:00Z`),
  );
  const totalSystem = stores?.reduce((sum, row) => sum + Number(row.received_cents), 0) ?? null;
  return (
    <>
      <AdminHeading
        title="Fechamento do mês"
        description={<>{label} loja a loja: o fechamento registrado no sistema antes de concluir a competência.</>}
        actions={
          <>
            <form method="get" className="search-box">
              <label htmlFor="closing-month">Mês</label>
              <input id="closing-month" className="input" type="month" name="mes" defaultValue={month} max={current} />
              <button className="btn" type="submit">
                Ver mês
              </button>
            </form>
            {isAdmin && (
              <details className="op-menu">
                <summary className="btn">
                  Meta mensal <Icon name="chevD" size={13} />
                </summary>
                <div className="menu" style={{ minWidth: 300, padding: 14 }}>
                  <form action={setOperationGoal} className="decision-form">
                    <div className="form-field">
                      <label htmlFor="operation-goal">Meta de vendas (R$)</label>
                      <input
                        id="operation-goal"
                        name="goal"
                        inputMode="decimal"
                        defaultValue={
                          goalRow?.operation_goal_cents ? (Number(goalRow.operation_goal_cents) / 100).toFixed(2).replace(".", ",") : ""
                        }
                        placeholder="100.000,00"
                      />
                    </div>
                    <p className="form-microcopy">Aparece nos Indicadores da operação e não altera o cálculo do fechamento.</p>
                    <button className="btn btn-primary" type="submit">
                      Salvar meta
                    </button>
                  </form>
                </div>
              </details>
            )}
            <a className="btn" href={`/operador/fechamento/exportar?mes=${month}`}>
              ↓ Baixar demonstrativo geral
            </a>
          </>
        }
      />
      <AdminMetrics>
        <AdminMetric
          label={<>Recebido em {label} (sistema)</>}
          value={closing && totalSystem !== null ? formatCents(totalSystem) : "Indisponível"}
          hint="parcelas com baixa no sistema"
        />
        <AdminMetric label="Lojas no fechamento" value={stores ? `${stores.length}` : "Indisponível"} hint="competência registrada" />
      </AdminMetrics>
      <AdminPanel className="is-flush">
        <>
          <AdminTable label="Fechamento por loja" scroll>
            <thead>
              <tr>
                <th>Loja</th>
                <th className="r">Sistema</th>
                <th className="r">Ação</th>
              </tr>
            </thead>
            <tbody>
              {stores?.map((row) => (
                <tr key={row.store_id}>
                  <td>
                    <div className="cell-main">{row.name}</div>
                  </td>
                  <td className="r strong">{formatCents(row.received_cents)}</td>
                  <td>
                    <div className="row-actions">
                      <a className="btn btn-sm" href={`/operador/fechamento/exportar?mes=${month}&loja=${row.store_id}`}>
                        ↓ Baixar demonstrativo
                      </a>
                      <Link className="btn btn-sm btn-primary" href="/operador/conciliacao">
                        Ver na conciliação
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
              {!stores?.length && (
                <tr>
                  <td colSpan={3}>
                    <div className="empty">
                      <h3>Fechamento indisponível</h3>
                      <p>
                        {storesError ? "Não foi possível carregar o resultado por loja." : "Nenhuma loja registrada nesta competência."}
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </AdminTable>
          <div className="table-foot">Este fechamento é o de {label}.</div>
        </>
      </AdminPanel>
      {operatorCan(membership.operator_role, "finance") && (
        <ClosingReconciliation month={month} category={params.conferencia} showAll={params.registros} page={params.pagina_conferencia} />
      )}
    </>
  );
}
