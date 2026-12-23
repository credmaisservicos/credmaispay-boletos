import Link from "next/link";
import { answerSelectedRequests, updateCustomerRequest } from "@/app/actions/customer-requests";
import { AdminBulkReplySubmit } from "./operator-service-controls";
import { Icon } from "@/components/op/icon";
import { slaStatus } from "@/lib/operator/service-rules.mjs";
import { waitLabel } from "@/lib/ui/labels";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { type RequestsView } from "./requests-view";

export function RequestsList({ view }: { view: RequestsView }) {
  const { canSeeCpf, requestQuery, replies, metrics, metricsValid, rows, appOfSale, back, hrefFor, statusLabel, statusClass } = view;
  return (
    <>
      {metricsValid && (
        <div className="screen-reader-only">
          {metrics?.kinds?.map((item) => (
            <span key={item.kind} title={`${item.count} pedido(s)`}>
              {item.kind === "segunda_via" ? "Segunda via" : item.kind} {item.count}
            </span>
          ))}
        </div>
      )}
      <div className="card">
        <div className="toolbar">
          <span style={{ flex: 1 }} />
          <form className="search-box" method="get">
            <Icon name="search" size={15} />
            <input
              className="input"
              type="search"
              name="q"
              defaultValue={requestQuery}
              placeholder="Nome ou assunto"
              aria-label="Buscar por nome ou assunto"
            />
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
        </div>
        {rows.length === 0 ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="checkCircle" size={26} />
            </div>
            <h3>Nenhuma conversa esperando</h3>
            <p>Quando um cliente chamar pelo app, a conversa aparece aqui.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Conversas de clientes do app</caption>
              <thead>
                <tr>
                  <th>
                    <span className="screen-reader-only">Selecionar</span>
                  </th>
                  <th>Cliente</th>
                  <th>Esperando</th>
                  <th>Situação</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const sla = row.status === "open" ? slaStatus(row.created_at) : null;
                  return (
                    <tr key={row.id}>
                      <td>
                        <input type="checkbox" form="bulk-reply" name="ids" value={row.id} aria-label={`Selecionar ${row.customer_name}`} />
                      </td>
                      <td>
                        <div className="cell-main">{row.customer_name}</div>
                        <div className="cell-sub">“{row.message}”</div>
                      </td>
                      <td>
                        {sla ? (
                          <span className={`sla ${sla.late ? "sla-bad" : "sla-ok"}`}>{sla.text}</span>
                        ) : (
                          <span className="muted">{waitLabel(row.created_at)}</span>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${statusClass(row.status)}`}>{statusLabel(row.status)}</span>
                      </td>
                      <td className="r">
                        <div className="row-actions">
                          <Link className="btn btn-sm btn-primary" href={hrefFor(row.id)}>
                            Responder
                          </Link>
                          <details className="op-menu">
                            <summary className="btn btn-sm">
                              Mais <Icon name="chevD" size={13} />
                            </summary>
                            <div className="menu">
                              <form action={updateCustomerRequest}>
                                <input type="hidden" name="id" value={row.id} />
                                <input type="hidden" name="voltar" value={back} />
                                <input type="hidden" name="mine" value="1" />
                                <button type="submit">Pegar para mim</button>
                              </form>
                              {row.sale_id && appOfSale.get(row.sale_id) && (
                                <Link href={`/operador/solicitacoes/${appOfSale.get(row.sale_id)}`}>Abrir venda</Link>
                              )}
                              {canSeeCpf && <Link href={cpfHref(row.cpf)}>Ficha do cliente</Link>}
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
        )}
        <div className="bulk-bar">
          <form id="bulk-reply" action={answerSelectedRequests}>
            <input type="hidden" name="voltar" value={back} />
            <select name="template" required defaultValue="">
              <option value="" disabled>
                Escolher resposta pronta
              </option>
              {(replies ?? []).map((reply) => (
                <option key={reply.id} value={reply.id}>
                  {reply.title}
                </option>
              ))}
            </select>
            <AdminBulkReplySubmit formId="bulk-reply" />
          </form>
        </div>
      </div>
    </>
  );
}
