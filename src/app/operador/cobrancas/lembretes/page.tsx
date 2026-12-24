import Link from "next/link";
import { retryNotification } from "@/app/actions/applications";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { positivePage } from "@/components/list-pagination";
import { queryText } from "@/lib/ui/search-params.mjs";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { formatDay, formatCents } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";
import { AdminAlert, AdminBar, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminTable } from "@/components/operator/admin-ui";

type Reminder = {
  id: string;
  store_id: string;
  installment_id: string | null;
  channel: string;
  scheduled_on: string;
  status: string;
  attempts: number;
  last_error_code: string | null;
  sent_at: string | null;
  reminder_kind: string;
};
const FILTERS = [
  { key: "falhas", label: "Falhas", status: "failed" },
  { key: "programadas", label: "Programadas", status: "scheduled" },
  { key: "enviando", label: "Em processamento", status: "sending" },
  { key: "enviadas", label: "Enviadas", status: "sent" },
  { key: "todas", label: "Todas", status: null },
] as const;

export default async function OperatorBillingRemindersPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; reagendado?: string; filtro?: string; canal?: string; q?: string; pagina?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canFinance = operatorCan(membership.operator_role, "finance");
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? FILTERS[0];
  const rawQuery = queryText(params.q);
  const page = positivePage(params.pagina);
  const { data: result, error } = await client.rpc("operator_billing_reminder_page", {
    p_status: filter.status,
    p_channel: params.canal || null,
    p_query: rawQuery,
    p_page: page,
  });
  const rows = (result?.rows ?? []) as Reminder[];
  const retryableCount = rows.filter((row) => row.status === "failed" && row.last_error_code !== "delivery_result_unknown").length;
  const excludedCount = rows.length - retryableCount;
  const installmentIds = rows.flatMap((row) => (row.installment_id ? [row.installment_id] : []));
  const [{ data: installments }, { data: stores }] = await Promise.all([
    selectByIds<{ id: string; sale_id: string; installment_number: number; amount_cents: number; due_on: string }>(
      client,
      "installments",
      "id, sale_id, installment_number, amount_cents, due_on",
      installmentIds,
    ),
    selectByIds<{ id: string; name: string }>(
      client,
      "stores",
      "id,name",
      rows.map((row) => row.store_id),
    ),
  ]);
  const targets = new Map(installments.map((item) => [item.id, item]));
  const storeName = new Map(stores.map((item) => [item.id, item.name]));
  const sales = await loadSaleContexts(
    client,
    installments.map((item) => item.sale_id),
  );
  const hrefFor = (key: string) =>
    `/operador/cobrancas/lembretes?${new URLSearchParams({ filtro: key, ...(rawQuery ? { q: rawQuery } : {}) })}`;
  return (
    <>
      <div className="views-bar">
        <span className="v-label">Cobrança</span>
        <Link className="btn btn-sm" href="/operador/cobranca-hoje">
          <Icon name="arrowL" size={13} />
          Voltar à cobrança
        </Link>
      </div>
      <AdminHeading
        title="Avisos automáticos"
        description="Mensagens que o sistema manda sozinho para o cliente. Acompanhe a fila e investigue falhas antes de reagendar."
        actions={
          <>
            <Link className="btn" href="/operador/configuracoes/cobranca">
              Régua de cobrança
            </Link>
          </>
        }
      />
      <AdminMetrics>
        <AdminMetric label="Falhas" value={filter.status === "failed" ? rows.length : "—"} hint="Revise o motivo antes de reagendar" />
        <AdminMetric label="Programadas" value={filter.status === "scheduled" ? rows.length : "—"} />
        <AdminMetric label="Em processamento" value={filter.status === "sending" ? rows.length : "—"} />
        <AdminMetric label="Aceitas pelo provedor" value={filter.status === "sent" ? rows.length : "—"} />
      </AdminMetrics>
      <AdminPanel className="is-flush">
        <AdminBar>
          <nav className="tabs" aria-label="Situação dos envios">
            {FILTERS.map((item) => (
              <Link className={`tab${item.key === filter.key ? " active" : ""}`} key={item.key} href={hrefFor(item.key)}>
                {item.label}
              </Link>
            ))}
          </nav>
          <span style={{ flex: 1 }} />
          <form className="search-box" method="get">
            <Icon name="search" size={15} />
            <input
              className="input"
              name="q"
              aria-label="Filtrar nesta lista"
              defaultValue={rawQuery}
              placeholder="Cliente, protocolo ou loja"
            />
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
        </AdminBar>
        {error ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="bell" size={26} />
            </div>
            <h3>Não foi possível carregar os avisos</h3>
            <p>Atualize para tentar novamente.</p>
          </div>
        ) : !rows.length ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="bell" size={26} />
            </div>
            <h3>Nenhum aviso neste filtro</h3>
            <p>Os avisos entram na fila quando a parcela tem boleto e a régua marca a data.</p>
          </div>
        ) : (
          <>
            <AdminAlert tone="info">
              Prévia do reagendamento: {retryableCount} elegível(is) e {excludedCount} excluído(s) nesta lista. Entregas incertas permanecem
              excluídas até a conciliação.
            </AdminAlert>
            <AdminTable label="Avisos automáticos" scroll>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Parcela</th>
                  <th>Data programada</th>
                  <th>Situação</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((job) => {
                  const target = targets.get(job.installment_id ?? "");
                  const sale = target ? sales.get(target.sale_id) : undefined;
                  const failed = job.status === "failed" && job.last_error_code !== "delivery_result_unknown";
                  return (
                    <tr key={job.id}>
                      <td>
                        <div className="cell-main">{sale?.customerName ?? "Cliente"}</div>
                        <div className="cell-sub">
                          {storeName.get(job.store_id) ?? "Loja"} · {job.channel === "email" ? "E-mail" : "WhatsApp"}
                        </div>
                      </td>
                      <td>{target ? `Parcela ${target.installment_number} · ${formatCents(target.amount_cents)}` : "—"}</td>
                      <td>{formatDay(job.scheduled_on)}</td>
                      <td>
                        <span className={`badge ${failed ? "b-red" : job.status === "sent" ? "b-green" : "b-blue"}`}>
                          {job.status === "failed"
                            ? "Falhou"
                            : job.status === "scheduled"
                              ? "Programada"
                              : job.status === "sent"
                                ? "Enviada"
                                : "Em processamento"}
                        </span>
                        {job.last_error_code && <div className="cell-sub">{job.last_error_code}</div>}
                      </td>
                      <td className="r">
                        <div className="row-actions">
                          {canFinance && failed && (
                            <form action={retryNotification}>
                              <input type="hidden" name="job_id" value={job.id} />
                              <AdminSubmit className="btn btn-sm">Reagendar</AdminSubmit>
                            </form>
                          )}
                          <details className="op-menu">
                            <summary className="btn btn-sm">
                              Mais <Icon name="chevD" size={13} />
                            </summary>
                            <div className="menu">
                              <Link href={`/operador/cobrancas/lembretes?filtro=${filter.key}&id=${job.id}`}>Ver detalhes</Link>
                              {target && <Link href={`/operador/cobrancas?abrir=${target.sale_id}`}>Abrir cobrança</Link>}
                            </div>
                          </details>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </AdminTable>
          </>
        )}
      </AdminPanel>
    </>
  );
}
