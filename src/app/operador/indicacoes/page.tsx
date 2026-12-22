import Link from "next/link";
import { setReferralStatus } from "@/app/actions/referrals";
import {
  AdminAlert,
  AdminBadge,
  AdminEmpty,
  AdminHeading,
  AdminMetric,
  AdminMetrics,
  AdminPanel,
  AdminPagination,
  AdminScreen,
  AdminTable,
} from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { fullCpfExportHref } from "@/lib/auth/step-up-target";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { REFERRAL_FILTERS as FILTERS, REFERRAL_STATUS as STATUS, referralFilter, type ReferralResult } from "@/lib/operator/referrals";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import "./operator-referrals.css";

const PAGE = 50;
const positivePage = (value?: string) => {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1_000_000) : 1;
};

export default async function OperatorReferralsPage({
  searchParams,
}: {
  searchParams: Promise<{ filtro?: string; pagina?: string; erro?: string; salvo?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const filter = referralFilter(params.filtro);
  const page = positivePage(params.pagina);
  const { data, error } = await client.rpc("operator_referrals", { p_status: filter === "todas" ? null : filter, p_page: page });
  const result = (data ?? { counts: {}, total: 0, rows: [] }) as ReferralResult;
  const canGrant = operatorCan(membership.operator_role, "finance");
  const canConfigure = operatorCan(membership.operator_role, "admin");
  const canSeeCpf = operatorCan(membership.operator_role, "credit");
  const hrefFor = (next: { filtro?: string; pagina?: number }) =>
    `/operador/indicacoes?filtro=${next.filtro ?? filter}${next.pagina && next.pagina > 1 ? `&pagina=${next.pagina}` : ""}`;
  const exportHref = `/operador/indicacoes/exportar?filtro=${filter}&pagina=${page}`;
  const count = (key: string) => Number(result.counts[key] ?? 0);
  const statusTone = (status: string): "neutral" | "info" | "success" | "warning" | "danger" =>
    status === "recompensada" ? "success" : status === "cancelada" ? "neutral" : status === "qualificada" ? "warning" : "info";

  return (
    <AdminScreen>
      <AdminHeading
        eyebrow="Clientes"
        title="Indique e ganhe"
        description="Indicações enviadas pelo app. O benefício vale quando a pessoa indicada faz a primeira compra."
        actions={
          <>
            {!error && (
              <a className="a2-button is-secondary" href={exportHref}>
                Exportar esta página
              </a>
            )}
            {!error && canSeeCpf && (
              <a className="a2-button is-secondary" href={fullCpfExportHref(exportHref)}>
                CSV com CPF completo
              </a>
            )}
          </>
        }
      />
      {params.erro && (
        <AdminAlert tone="danger">
          Não foi possível atualizar a indicação. Só indicações que viraram compra podem receber o benefício.
        </AdminAlert>
      )}
      {params.salvo === "recompensada" && <AdminAlert tone="success">Benefício marcado como concedido.</AdminAlert>}
      {params.salvo === "cancelada" && <AdminAlert tone="success">Indicação cancelada.</AdminAlert>}
      {error && <AdminAlert tone="danger">Não foi possível carregar as indicações.</AdminAlert>}
      <AdminMetrics>
        {(["pendente", "qualificada", "recompensada", "cancelada"] as const).map((key, index) => (
          <Link key={key} className="a2-referral-metric-link" href={hrefFor({ filtro: key })}>
            <AdminMetric
              label={STATUS[key].label}
              value={count(key)}
              hint={
                ["Esperando a primeira compra", "Compra feita; benefício pendente", "Ciclo concluído", "Não contam para o benefício"][index]
              }
            />
          </Link>
        ))}
      </AdminMetrics>
      {canConfigure && (
        <p className="a2-referral-config-link">
          <Link className="a2-button is-secondary" href="/operador/configuracoes/indicacoes">
            Configurar benefício
          </Link>
        </p>
      )}
      <AdminPanel
        title={filter === "todas" ? "Todas as indicações" : STATUS[filter].label}
        description={error ? "Contagem indisponível." : `${Number(result.total)} indicação(ões) neste filtro.`}
      >
        <nav className="a2-referral-tabs" aria-label="Filtrar indicações">
          {FILTERS.map((key) => (
            <Link key={key} href={hrefFor({ filtro: key })} aria-current={filter === key ? "page" : undefined}>
              {key === "todas" ? "Todas" : STATUS[key].label}
            </Link>
          ))}
        </nav>
        {!error && result.rows.length === 0 && (
          <AdminEmpty
            title={filter === "qualificada" ? "Nenhum benefício pendente" : "Nenhuma indicação neste filtro"}
            description={
              filter === "qualificada"
                ? "Quando uma indicação virar compra, ela aparece aqui para registrar o benefício."
                : "Os clientes enviam indicações pelo aplicativo."
            }
          />
        )}
        {!!result.rows.length && (
          <AdminTable label="Indicações de clientes">
            <thead>
              <tr>
                <th>Quem indicou</th>
                <th>Pessoa indicada</th>
                <th>Loja</th>
                <th>Situação e datas</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row) => {
                const status = STATUS[row.status] ?? { label: row.status, tone: "" };
                return (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.referrer_name}</strong>
                      <small className="a2-referral-muted">
                        CPF {formatCpf(row.referrer_cpf)} · código {row.code}
                      </small>
                    </td>
                    <td>
                      {row.application_id ? (
                        <Link href={`/operador/solicitacoes/${row.application_id}`}>{row.referred_name}</Link>
                      ) : (
                        row.referred_name
                      )}
                      {row.qualified_at && (
                        <small className="a2-referral-muted">
                          Compra qualificada · {formatDateTime(row.qualified_at)}
                          {row.application_id && (
                            <>
                              {" "}
                              · <Link href={`/operador/solicitacoes/${row.application_id}`}>Ficha</Link>
                            </>
                          )}
                        </small>
                      )}
                    </td>
                    <td>
                      <Link href={`/operador/lojas/${row.store_id}`}>{row.store}</Link>
                    </td>
                    <td>
                      <AdminBadge tone={statusTone(row.status)}>{status.label}</AdminBadge>
                      {row.note && <small className="a2-referral-muted">{row.note}</small>}
                      <small className="a2-referral-muted">Indicação · {formatDateTime(row.created_at)}</small>
                      {row.rewarded_at && (
                        <small className="a2-referral-muted">
                          Benefício · {formatDateTime(row.rewarded_at)}
                          {row.rewarded_by ? ` · ${row.rewarded_by}` : ""}
                        </small>
                      )}
                      {row.cancelled_at && <small className="a2-referral-muted">Cancelada · {formatDateTime(row.cancelled_at)}</small>}
                    </td>
                    <td>
                      {canGrant && (row.status === "qualificada" || row.status === "pendente") && (
                        <details className="a2-referral-action">
                          <summary className="a2-button is-secondary">
                            {row.status === "qualificada" ? "Registrar benefício" : "Cancelar"}
                          </summary>
                          {row.status === "qualificada" && (
                            <form action={setReferralStatus}>
                              <input type="hidden" name="id" value={row.id} />
                              <input type="hidden" name="filtro" value={filter} />
                              <input type="hidden" name="status" value="recompensada" />
                              <label className="a2-field">
                                Observação opcional
                                <input name="note" maxLength={300} />
                              </label>
                              <p>Registre depois de conceder o benefício fora do sistema.</p>
                              <label className="a2-referral-confirm">
                                <input type="checkbox" required /> Confirmo que o benefício foi concedido.
                              </label>
                              <AdminSubmit className="is-primary">Confirmar benefício</AdminSubmit>
                            </form>
                          )}
                          <form action={setReferralStatus}>
                            <input type="hidden" name="id" value={row.id} />
                            <input type="hidden" name="filtro" value={filter} />
                            <input type="hidden" name="status" value="cancelada" />
                            <label className="a2-field">
                              Observação opcional
                              <input name="note" maxLength={300} />
                            </label>
                            <label className="a2-referral-confirm">
                              <input type="checkbox" required /> Confirmo a alteração desta indicação.
                            </label>
                            <AdminSubmit className="is-secondary">Cancelar indicação</AdminSubmit>
                          </form>
                        </details>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </AdminTable>
        )}
        <AdminPagination
          page={page}
          count={Number(result.total)}
          pageSize={PAGE}
          href={(next) => hrefFor({ pagina: next })}
          label="Páginas de indicações"
        />
      </AdminPanel>
    </AdminScreen>
  );
}
