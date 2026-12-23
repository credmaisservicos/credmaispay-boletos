import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminPanel, AdminTable } from "@/components/operator/admin-ui";
import { HEARTBEAT_LIMITS } from "@/lib/health";
import { formatDateTime } from "@/lib/ui/labels";
import { type HealthView } from "./health-view";

export function HealthSummary({ view }: { view: HealthView }) {
  const { checksError, failures, failuresError, storesWithoutAccount, storesError, pendingQueues } = view;
  return (
    <>
      <div className="grid-2">
        <AdminPanel title="Filas que precisam de atenção" description="Itens que aguardam uma ação operacional.">
          {checksError ? (
            <AdminAlert tone="danger">Não foi possível consultar as filas.</AdminAlert>
          ) : !pendingQueues.length && !storesWithoutAccount ? (
            <AdminEmpty title="Nenhuma fila com itens pendentes" />
          ) : (
            <ul className="a2-health-list">
              {storesError ? (
                <li>
                  <AdminBadge tone="warning">Indisponível</AdminBadge>
                  <span>Consulta de lojas sem conta de recebimento.</span>
                </li>
              ) : (
                Boolean(storesWithoutAccount) && (
                  <li>
                    <AdminBadge tone="danger">{storesWithoutAccount}</AdminBadge>
                    <span>
                      <Link className="a2-text-link" href="/operador/lojas?filtro=incompleto">
                        Lojas ativas sem conta de recebimento
                      </Link>
                      <small>As antecipações ficam travadas até o cadastro da conta.</small>
                    </span>
                  </li>
                )
              )}
              {pendingQueues.map((row) => (
                <li key={row.check_key}>
                  <AdminBadge tone={row.meta?.alert ? "warning" : "info"}>{row.count}</AdminBadge>
                  <span>
                    <Link className="a2-text-link" href={row.meta!.href}>
                      {row.meta!.label}
                    </Link>
                    <small>{row.meta!.action}</small>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </AdminPanel>
        <AdminPanel title="Falhas recentes" description="Últimas 30 falhas registradas pelas rotinas.">
          {failuresError ? (
            <AdminAlert tone="danger">Não foi possível consultar o histórico de falhas.</AdminAlert>
          ) : !failures?.length ? (
            <AdminEmpty title="Nenhuma falha registrada" />
          ) : (
            <AdminTable label="Falhas de rotinas">
              <thead>
                <tr>
                  <th>Rotina</th>
                  <th>Data</th>
                  <th>Erro</th>
                </tr>
              </thead>
              <tbody>
                {failures.map((row) => (
                  <tr key={row.id}>
                    <td>{HEARTBEAT_LIMITS[row.job]?.label ?? (row.job === "app" ? "Erro no servidor" : row.job)}</td>
                    <td>{formatDateTime(row.created_at)}</td>
                    <td>{row.error ?? "Erro não informado"}</td>
                  </tr>
                ))}
              </tbody>
            </AdminTable>
          )}
        </AdminPanel>
      </div>
    </>
  );
}
