import Link from "next/link";
import { AdminAlert, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { operatorCan } from "@/lib/operator/permissions";
import { loadDashboardView, integer } from "./dashboard-view";
import { DashboardQueueAndResults } from "./dashboard-queue";
import { DashboardIndicators } from "./dashboard-indicators";
import { DashboardStores } from "./dashboard-stores";

export default async function OperatorDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; desde?: string; q?: string; pagina?: string; ordem?: string; direcao?: string }>;
}) {
  const view = await loadDashboardView({
    searchParams,
  });
  const { error, support, customerSupport, role, query, failed, priorities } = view;
  return (
    <AdminScreen>
      <div className="rede-screen">
        <AdminHeading
          eyebrow="Operação"
          title="Painel gerencial"
          description="Prioridades da equipe, resultados financeiros e desempenho das lojas."
          actions={
            <>
              <Link className="btn btn-primary" href="/operador/caixa">
                Abrir caixa de entrada
              </Link>
              {operatorCan(role, "credit") && (
                <Link className="btn" href="/operador/fila">
                  Abrir fila de análise
                </Link>
              )}
              {operatorCan(role, "finance") && (
                <a className="btn" href={`/operador/painel/exportar?${new URLSearchParams(query)}`}>
                  Exportar CSV
                </a>
              )}
            </>
          }
        />
        {failed.length > 0 && <AdminAlert tone="warning">Algumas consultas estão indisponíveis: {failed.join(", ")}.</AdminAlert>}
        {error && <AdminAlert tone="danger">Indicadores e carteira indisponíveis. Atualize a página para tentar novamente.</AdminAlert>}

        <AdminPanel title="Atenção agora" description="Itens que podem exigir ação da equipe.">
          <AdminPanel className="is-flush">
            <div className="task-list">
              {priorities.map(({ href, label, result }) => {
                const count = result ? (result as { count?: number | null }).count : (support.count ?? 0) + (customerSupport.count ?? 0);
                const failedQuery = result ? Boolean((result as { error?: unknown }).error) : support.error || customerSupport.error;
                return (
                  <Link className="a2-priority-link" href={href} key={label}>
                    <span>{label}</span>
                    <strong>{failedQuery ? "—" : integer.format(count ?? 0)}</strong>
                  </Link>
                );
              })}
            </div>
          </AdminPanel>
        </AdminPanel>

        <DashboardQueueAndResults view={view} />

        <DashboardIndicators view={view} />

        <DashboardStores view={view} />

        <AdminPanel
          title="Como ler estes números"
          description="A taxa de aprovação considera aprovadas ÷ (aprovadas + recusadas). O valor recebido é diferente do saldo bancário e não representa lucro. Uma venda pode ocorrer após uma aprovação do período anterior."
        >
          <p className="a2-muted">
            O total recebido inclui entradas e parcelas pagas no período, inclusive as de acordos. O saldo desconta os repasses
            vinculados a esses pagamentos, exceto os cancelados, e as antecipações concluídas no período. Os repasses pendentes
            incluem os que aguardam aprovação, estão em processamento ou tiveram falha, independentemente do período.
          </p>
        </AdminPanel>
      </div>
    </AdminScreen>
  );
}
