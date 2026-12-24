import Link from "next/link";
import { recoverOperationalDelivery } from "@/app/actions/delivery-recovery";
import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadSaleContexts } from "@/lib/queries/billing";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";
import { AdminBar, AdminHeading, AdminPanel, AdminTable } from "@/components/operator/admin-ui";

type Delivery = {
  id: string;
  kind: string;
  reference_id: string | null;
  store_id: string | null;
  status: string;
  attempts: number;
  error_code: string | null;
  created_at: string;
  updated_at: string;
  retry_after: string;
  channel_outcomes: Record<string, string>;
};
const FILTERS = {
  todos: { label: "Todos", states: ["pending", "reserved", "sending", "failed", "unknown", "sent", "cancelled"] },
  falha: { label: "Com falha", states: ["failed", "unknown"] },
  entregue: { label: "Entregues", states: ["sent"] },
} as const;
const KINDS: Record<string, string> = {
  promise: "Promessa de pagamento",
  contract: "Lembrete de contrato",
  welcome: "Link de aceite",
  monthly: "Resumo mensal",
};
const STATES: Record<string, string> = {
  pending: "Pendente",
  reserved: "Reservada",
  sending: "Enviando",
  sent: "Entregue",
  failed: "Falhou",
  unknown: "Resultado desconhecido",
  cancelled: "Encerrada",
};

export default async function OperatorDeliveriesPage({
  searchParams,
}: {
  searchParams: Promise<{ filtro?: string; pagina?: string; erro?: string; atualizada?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const filter = params.filtro && Object.hasOwn(FILTERS, params.filtro) ? (params.filtro as keyof typeof FILTERS) : "todos";
  const page = Math.max(1, Number.parseInt(params.pagina ?? "1", 10) || 1);
  const { data, error } = await client
    .from("operational_deliveries")
    .select("id,kind,reference_id,store_id,status,attempts,error_code,created_at,updated_at,retry_after,channel_outcomes")
    .in("status", FILTERS[filter].states)
    .order("created_at", { ascending: false })
    .range((page - 1) * 50, page * 50);
  const rows = (data ?? []) as Delivery[];
  const [{ data: stores }, { data: contacts }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(
      client,
      "stores",
      "id,name",
      rows.map((row) => row.store_id ?? ""),
    ),
    selectByIds<{ id: string; sale_id: string }>(
      client,
      "collection_contacts",
      "id,sale_id",
      rows.filter((row) => row.kind === "promise").map((row) => row.reference_id ?? ""),
    ),
  ]);
  const storeNames = new Map(stores.map((row) => [row.id, row.name]));
  const promiseSales = new Map(contacts.map((row) => [row.id, row.sale_id]));
  const sales = await loadSaleContexts(
    client,
    rows.map((row) =>
      row.kind === "contract" || row.kind === "welcome" ? (row.reference_id ?? "") : (promiseSales.get(row.reference_id ?? "") ?? ""),
    ),
  );
  const canRecover = operatorCan(membership.operator_role, "admin");

  return (
    <>
      <AdminHeading
        title="Envios"
        description="Tudo que saiu para clientes e lojas: lembretes, cobranças e aceites. Falha aqui é cliente sem aviso — reenvie ou corrija o contato."
        actions={
          <>
            <Link className="btn" href="/operador/saude">
              Saúde do sistema
            </Link>
          </>
        }
      />
      <AdminPanel className="is-flush">
        <AdminBar>
          <nav className="tabs" aria-label="Filtrar entregas">
            {Object.entries(FILTERS).map(([key, item]) => (
              <Link className={`tab${filter === key ? " active" : ""}`} key={key} href={`/operador/entregas?filtro=${key}`}>
                {item.label}
                {filter === key && <span className="t-count">{rows.length}</span>}
              </Link>
            ))}
          </nav>
        </AdminBar>
        {error ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="send" size={26} />
            </div>
            <h3>Não foi possível carregar os envios</h3>
            <p>Atualize para tentar novamente.</p>
          </div>
        ) : !rows.length ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="send" size={26} />
            </div>
            <h3>Nenhum envio aqui</h3>
            <p>Mensagens enviadas a clientes e lojas aparecem neste registro.</p>
          </div>
        ) : (
          <AdminTable label="Envios" scroll>
            <thead>
              <tr>
                <th>Mensagem</th>
                <th>Quando</th>
                <th>Situação</th>
                <th className="r">Ação</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const saleId =
                  row.kind === "contract" || row.kind === "welcome" ? row.reference_id : promiseSales.get(row.reference_id ?? "");
                const sale = saleId ? sales.get(saleId) : undefined;
                const bad = row.status === "failed" || row.status === "unknown";
                const channelOutcomes = Object.entries(row.channel_outcomes ?? {}).filter(([channel, outcome]) => channel && outcome);
                return (
                  <tr key={row.id}>
                    <td>
                      <div className="cell-main">{KINDS[row.kind] ?? row.kind}</div>
                      <div className="cell-sub">{sale?.customerName ?? (row.store_id ? storeNames.get(row.store_id) : "Loja") ?? "—"}</div>
                    </td>
                    <td>{formatDateTime(row.created_at)}</td>
                    <td>
                      <span className={`badge ${bad ? "b-red" : row.status === "sent" ? "b-green" : "b-blue"}`}>
                        {STATES[row.status] ?? row.status}
                      </span>
                      {row.error_code && <div className="cell-sub">{row.error_code}</div>}
                      {channelOutcomes.length > 0 && (
                        <div className="cell-sub" aria-label="Última tentativa por canal">
                          Última tentativa por canal: {channelOutcomes.map(([channel, outcome]) => `${channel}: ${outcome}`).join(" · ")}
                        </div>
                      )}
                    </td>
                    <td className="r">
                      <div className="row-actions">
                        {bad && canRecover && (
                          <AdminConfirmAction
                            action={recoverOperationalDelivery}
                            hidden={{ id: row.id, updated_at: row.updated_at, filtro: filter, pagina: String(page) }}
                            label="Conferir e liberar"
                            warning="Confira a evidência do provedor antes de liberar outra tentativa."
                            confirmationName="confirmed"
                            confirmationValue="yes"
                            confirmLabel="Confirmo esta operação"
                          >
                            <label>
                              Motivo
                              <textarea name="note" minLength={10} maxLength={1000} required />
                            </label>
                            <select name="outcome" required defaultValue="">
                              <option value="" disabled>
                                Resultado
                              </option>
                              <option value="retry">Liberar tentativa</option>
                              <option value="sent">Registrar como entregue</option>
                              <option value="cancel">Encerrar</option>
                            </select>
                          </AdminConfirmAction>
                        )}
                        <details className="op-menu">
                          <summary className="btn btn-sm">
                            Mais <Icon name="chevD" size={13} />
                          </summary>
                          <div className="menu">{bad && <Link href="/operador/contatos-invalidos">Corrigir contato</Link>}</div>
                        </details>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </AdminTable>
        )}
      </AdminPanel>
    </>
  );
}
