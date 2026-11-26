import { customerTimelineKind } from "../../../lib/customer/timeline.mjs";
import { validMonth } from "../../../lib/customer-field-modules.mjs";

/** @param {{q?: string | string[], status?: string | string[], periodo?: string | string[]}} filters */
export function purchaseListQuery({ q, status, periodo }) {
  const query = new URLSearchParams();
  if (status === "andamento" || status === "quitadas") query.set("status", status);
  if (typeof q === "string" && q.trim()) query.set("q", q.trim().slice(0, 120));
  if (typeof periodo === "string" && validMonth(periodo)) query.set("periodo", periodo);
  return query;
}

/**
 * @param {string} subject
 * @param {string} [saleId]
 * @param {string} [item]
 */
export function supportHref(subject, saleId, item) {
  const query = new URLSearchParams({ assunto: subject });
  if (saleId) query.set("compra", saleId);
  if (item) query.set("item", item);
  return `/cliente/atendimento?${query}#novo`;
}

/** @param {string} [id] */
export function requestThreadHref(id) {
  return id ? `/cliente/atendimento#pedido-${encodeURIComponent(id)}` : "/cliente/atendimento#pedidos";
}

/** @param {string} saleId @param {number} installment */
export function installmentActivityHref(saleId, installment) {
  return `/cliente/compras/${encodeURIComponent(saleId)}?parcela=${installment}#parcela-${installment}`;
}

/** @typedef {{status: string, period?: string, purchase?: string}} PaymentFilters */
/** @param {PaymentFilters} filters */
export function paymentListHref(filters) {
  return `/cliente/pagamentos?${paymentQuery(filters)}#lista`;
}

/** @param {PaymentFilters} filters @param {string} item */
export function paymentDetailHref(filters, item) {
  const query = paymentQuery(filters);
  query.set("item", item);
  return `/cliente/pagamentos?${query}#detalhe`;
}

/** @param {PaymentFilters} filters */
function paymentQuery({ status, period, purchase }) {
  const query = new URLSearchParams({ status });
  if (period) query.set("periodo", period);
  if (purchase) query.set("compra", purchase);
  return query;
}

/** @param {string | string[]} [value] */
export function historyReturnHref(value) {
  if (typeof value !== "string" || !value || value.length > 180) return null;
  const from = new URLSearchParams(value);
  const query = new URLSearchParams();
  const page = from.get("pagina");
  if (page && /^[1-9][0-9]{0,5}$/.test(page)) query.set("pagina", page);
  const kind = customerTimelineKind(from.get("tipo"));
  if (kind) query.set("tipo", kind);
  if (from.get("novidades") === "1") query.set("novidades", "1");
  return query.size ? `/cliente/historico?${query}` : "/cliente/historico";
}
