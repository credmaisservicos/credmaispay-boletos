import Link from "next/link";
import { AdminAlert, AdminEmpty, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { formatCents } from "@/lib/ui/labels";
import { type BureauView } from "./bureau-view";

export function BureauCosts({ view }: { view: BureauView }) {
  const { month, sampleError, totals, totalsError, salesError, completeCost, charged, storeCost, operatorCost, points, costRows } = view;
  return (
    <>
      <details id="cs-custos" className="a2-panel is-pad">
        <summary className="section-title">Custos e vendas</summary>
        <div className="a2-consult-insight-grid">
          <AdminPanel title="Custo no mês" description={`${month} · todas as lojas e consultas de análise`}>
            {totalsError || !totals ? (
              <AdminAlert tone="warning">Não foi possível carregar os totais do mês.</AdminAlert>
            ) : (
              <div className="a2-cost-summary">
                <strong>{formatCents(storeCost + operatorCost)}</strong>
                <dl>
                  <div>
                    <dt>Lojas (custo)</dt>
                    <dd>{formatCents(storeCost)}</dd>
                  </div>
                  <div>
                    <dt>Cobrado das lojas</dt>
                    <dd>{formatCents(charged)}</dd>
                  </div>
                  <div>
                    <dt>Receita (margem)</dt>
                    <dd>{formatCents(charged - storeCost)}</dd>
                  </div>
                  <div>
                    <dt>Análise (CredCompras)</dt>
                    <dd>{formatCents(operatorCost)}</dd>
                  </div>
                </dl>
              </div>
            )}
            {sampleError ? (
              <AdminAlert tone="warning">Não foi possível carregar a distribuição diária.</AdminAlert>
            ) : (
              <svg
                className="a2-consult-chart"
                viewBox="0 0 600 160"
                preserveAspectRatio="none"
                role="img"
                aria-label={`Consultas por dia em ${month}`}
              >
                <polyline points="0,150 600,150" stroke="var(--admin-line)" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
                <polyline
                  points={points}
                  stroke="var(--admin-accent)"
                  strokeWidth="3"
                  fill="none"
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </AdminPanel>
          <AdminPanel title="Custo × vendas por loja">
            {sampleError || salesError ? (
              <AdminAlert tone="warning">Não foi possível calcular o custo por venda.</AdminAlert>
            ) : !completeCost ? (
              <p className="a2-helptext">Custo por venda indisponível com os dados deste recorte.</p>
            ) : costRows.length === 0 ? (
              <AdminEmpty title="Nenhuma loja consultou neste recorte" />
            ) : (
              <AdminTable label="Custo de consulta por loja">
                <thead>
                  <tr>
                    <th>Loja</th>
                    <th>Consultas</th>
                    <th>Custo</th>
                    <th>Vendas</th>
                    <th>Custo/venda</th>
                  </tr>
                </thead>
                <tbody>
                  {costRows.map(([id, row]) => (
                    <tr key={id}>
                      <td>
                        <Link href={`/operador/lojas/${id}`}>{row.name}</Link>
                      </td>
                      <td>{row.consults}</td>
                      <td>{formatCents(row.cost)}</td>
                      <td>{row.sales}</td>
                      <td>{row.sales ? formatCents(Math.round(row.cost / row.sales)) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </AdminTable>
            )}
          </AdminPanel>
        </div>
      </details>
    </>
  );
}
