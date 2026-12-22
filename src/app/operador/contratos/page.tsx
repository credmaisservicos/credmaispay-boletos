import Link from "next/link";
import { Icon } from "@/components/op/icon";
import { remindContract } from "@/app/actions/wave3";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { telHref, waitText } from "@/lib/operator/sales-customers-view";
import { loadSaleContexts } from "@/lib/queries/billing";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";
import { positivePage } from "@/components/list-pagination";
import { AdminPagination } from "@/components/operator/admin-ui";

const clock = () => Date.now();
const DELIVERY_STATUS: Record<string, string> = {
  pending: "Nova tentativa liberada",
  reserved: "Aguardando envio",
  sending: "Enviando",
  sent: "Aceito pelo provedor; recebimento não confirmado",
  failed: "Falha confirmada",
  unknown: "Resultado desconhecido",
  cancelled: "Encerrado sem reenvio",
};

export default async function PendingContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ enviado?: string; erro?: string; pagina?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const page = positivePage(params.pagina);
  const pageSize = 50;
  const { data, error, count } = await client
    .from("sale_contracts")
    .select("sale_id, store_id, created_at", { count: "exact" })
    .eq("status", "pending")
    .order("created_at")
    .range((page - 1) * pageSize, page * pageSize - 1);
  const rows = data ?? [];
  const [sales, { data: stores }] = await Promise.all([
    loadSaleContexts(
      client,
      rows.map((row) => row.sale_id),
    ),
    selectByIds<{ id: string; name: string }>(
      client,
      "stores",
      "id, name",
      rows.map((row) => row.store_id),
    ),
  ]);
  const [{ data: customers }, { data: deliveries, error: deliveryError }] = await Promise.all([
    selectByIds<{ id: string; cpf: string; phone: string }>(
      client,
      "customers",
      "id, cpf, phone",
      [...sales.values()].map((sale) => sale.customerId).filter((id): id is string => Boolean(id)),
    ),
    selectByIds<{ reference_id: string; status: string; updated_at: string; channel_outcomes: Record<string, string> | null }>(
      client,
      "operational_deliveries",
      "reference_id, status, updated_at, channel_outcomes",
      rows.map((row) => row.sale_id),
      "reference_id",
      { kind: "contract" },
    ),
  ]);
  const latestDelivery = new Map(
    [...deliveries].sort((a, b) => a.updated_at.localeCompare(b.updated_at)).map((delivery) => [delivery.reference_id, delivery]),
  );
  const customerById = new Map(customers.map((row) => [row.id, row]));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const now = clock();
  const errorMessage =
    params.erro === "canal"
      ? "Nenhum canal aceitou o envio. Confira a disponibilidade e os contatos autorizados; a falha foi registrada."
      : params.erro === "incerto"
        ? "O envio pode ter ocorrido. Confira Entregas antes de liberar outra tentativa."
        : params.erro === "pendente"
          ? "Já existe uma entrega pendente, incerta ou recente, ou o limite de três lembretes foi atingido. Confira Entregas."
          : "Não foi possível solicitar o envio.";
  const canCredit = operatorCan(membership.operator_role, "credit");

  return (
    <>
      <div className="screen-head">
        <div className="titles">
          <h1>Aguardando aceite</h1>
          <div className="lede">
            Contratos aprovados que o cliente ainda não assinou. Passou de 2 dias, vale um lembrete — a venda só vale depois do aceite.
          </div>
        </div>
      </div>
      {params.enviado && (
        <div className="card card-pad" role="status">
          Pedido de envio aceito por pelo menos um provedor. Isso não confirma recebimento ou leitura pelo cliente.
        </div>
      )}
      {params.erro && (
        <div className="card card-pad" role="alert">
          {errorMessage}
        </div>
      )}
      {error ? (
        <div className="card">
          <div className="empty">
            <h3>Não foi possível carregar os contratos</h3>
            <p>Atualize a página para tentar novamente.</p>
          </div>
        </div>
      ) : rows.length === 0 ? (
        <div className="card">
          <div className="empty">
            <Icon name="checkCircle" size={26} />
            <h3>Nenhum aceite parado</h3>
            <p>Contratos aprovados aguardando a assinatura do cliente aparecem aqui.</p>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="toolbar">
            <span style={{ flex: 1 }} />
            <Link className="btn btn-sm" href="/operador/contratos">
              <Icon name="clock" size={13} />
              Maior tempo parado
            </Link>
          </div>
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Contratos aguardando aceite</caption>
              <thead>
                <tr>
                  <th className="check-cell">
                    <span className="screen-reader-only">Selecionar</span>
                  </th>
                  <th>Cliente</th>
                  <th className="r">Contrato</th>
                  <th>Tempo parado</th>
                  <th>Último canal</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const sale = sales.get(row.sale_id);
                  const customer = sale?.customerId ? customerById.get(sale.customerId) : undefined;
                  const delivery = latestDelivery.get(row.sale_id);
                  const channels = [
                    delivery?.channel_outcomes?.email && "E-mail",
                    delivery?.channel_outcomes?.whatsapp && "WhatsApp",
                    delivery?.channel_outcomes?.sms && "SMS",
                  ]
                    .filter(Boolean)
                    .join(" e ");
                  const ageHours = Math.max(0, Math.floor((now - Date.parse(row.created_at)) / 3_600_000));
                  const slaClass = ageHours > 48 ? "sla-bad" : ageHours >= 33.6 ? "sla-warn" : "sla-ok";
                  const elapsed = waitText(row.created_at, now).replace("dia(s)", "dias");
                  return (
                    <tr key={row.sale_id} data-open="aceite">
                      <td className="check-cell">
                        <input
                          className="row-check"
                          type="checkbox"
                          name="sale_id"
                          value={row.sale_id}
                          aria-label={`Selecionar ${sale?.customerName ?? "Cliente"}`}
                        />
                      </td>
                      <td>
                        <div className="cell-main">
                          {sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : "Cliente"}
                        </div>
                        <div className="cell-sub">
                          {storeName.get(row.store_id) ?? "Loja"} · {sale?.protocol ?? "Protocolo indisponível"}
                        </div>
                      </td>
                      <td className="r">
                        <div className="strong">—</div>
                        <div className="cell-sub">{sale?.installmentCount ?? "—"} parcelas</div>
                      </td>
                      <td>
                        <span className={`sla ${slaClass}`}>
                          <Icon name="clock" size={12} />
                          parado {elapsed}
                          {ageHours > 48 ? " · SLA estourado" : ""}
                        </span>
                      </td>
                      <td>
                        {delivery ? (
                          <>
                            <div>{channels || "—"}</div>
                            <div className="cell-sub">
                              {DELIVERY_STATUS[delivery.status] ?? "Em conferência"} · {formatDateTime(delivery.updated_at)}
                            </div>
                          </>
                        ) : (
                          <span className="muted small">{deliveryError ? "Histórico indisponível" : "Nenhum lembrete registrado"}</span>
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          <form action={remindContract}>
                            <input type="hidden" name="sale_id" value={row.sale_id} />
                            <button className="btn btn-sm btn-primary" type="submit">
                              <Icon name="send" size={14} />
                              Lembrar cliente
                            </button>
                          </form>
                          <details className="op-menu">
                            <summary className="btn btn-sm">
                              Mais <Icon name="chevD" size={13} />
                            </summary>
                            <div className="menu">
                              {customer && telHref(customer.phone) && <a href={telHref(customer.phone)!}>Ligar</a>}
                              {customer && (
                                <Link href={canCredit ? cpfHref(customer.cpf) : `/operador/cpf/r/${customer.id}`}>Ficha do cliente</Link>
                              )}
                              <Link href={`/operador/solicitacoes/${sale?.applicationId ?? row.sale_id}`}>Abrir contrato</Link>
                            </div>
                          </details>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {count != null && (
            <AdminPagination
              page={page}
              count={count}
              pageSize={pageSize}
              href={(next) => (next > 1 ? `/operador/contratos?pagina=${next}` : "/operador/contratos")}
              label="Páginas de contratos aguardando aceite"
            />
          )}
        </div>
      )}
    </>
  );
}
