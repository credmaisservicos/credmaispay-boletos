import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { cancelNetworkStockTransfer, createNetworkStockTransfer } from "@/app/actions/network-stock";
import { ModalAction } from "@/components/modal-action";
import { ConfirmAction } from "@/components/confirm-action";
import { PageHeader } from "@/components/chronicle/page-header";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { TableScroll } from "@/components/ui/data-table";
import { requireRole } from "@/lib/auth/access";
import { variantLabel } from "@/lib/store/niches";
import { formatDateTime } from "@/lib/ui/labels";
import { queryText } from "@/lib/ui/search-params.mjs";
import { NetworkNavigation, networkUnitLabel, type NetworkUnit } from "../network-overview";

export const metadata: Metadata = { title: "Estoque da rede · CredMaisPay" };

type Variant = { key: string; variant_id: string; attributes: Record<string, string> | null; sku: string | null; stock_qty: number };
type UnitStock = { store_id: string; product_id: string; active: boolean; stock_qty: number; variants: Variant[] };
type Product = { key: string; name: string; sku: string | null; units: UnitStock[] };
type Transfer = { id: string; from_store_id: string; to_store_id: string; quantity: number; status: string; note: string | null;
  created_at: string; finished_at: string | null; product_name: string; variant_attributes: Record<string, string> | null };

const ERRORS: Record<string, string> = {
  dados: "Confira origem, destino, produto e quantidade.",
  saldo: "A unidade de origem não tem essa quantidade em estoque.",
  variacao: "Escolha a variação do produto.",
  produto: "O produto precisa estar no catálogo das duas unidades, com controle de estoque.",
  acesso: "Essas unidades não estão na rede que você administra.",
  enviar: "Não foi possível registrar a transferência. Tente de novo.",
  cancelar: "Não foi possível cancelar. A transferência pode já ter sido recebida.",
  previa: "A transferência está disponível após entrar na sua conta.",
};
const STATUS: Record<string, string> = { em_transito: "Em trânsito", recebida: "Recebida", cancelada: "Cancelada" };

/** Balance of each product in every unit of the network, and transfers between units. */
export default async function NetworkStockPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const [params, { data: network, error: networkError }] = await Promise.all([searchParams, client.rpc("my_store_network")]);
  const units = ((network ?? []) as NetworkUnit[]).filter((unit) => unit.active);
  const search = queryText(params.q, 80);
  const [stock, transfers] = units.length ? await Promise.all([
    client.rpc("store_network_stock", { p_query: search || null }),
    client.rpc("store_network_transfers", { p_status: null }),
  ]) : [{ data: null, error: null }, { data: null, error: null }];
  const products = ((stock.data as { products?: Product[] } | null)?.products ?? []);
  const recent = ((transfers.data as { items?: Transfer[] } | null)?.items ?? []);
  const name = new Map(units.map((unit) => [unit.store_id, networkUnitLabel(unit)]));
  const errorText = typeof params.erro === "string" && Object.hasOwn(ERRORS, params.erro) ? ERRORS[params.erro] : null;

  return <div className="chronicle-page units-main">
    <PageHeader title="Estoque da rede" description="Veja quanto cada unidade tem de um produto e envie peças de uma unidade para outra. A unidade que recebe confirma a chegada em Produtos › Estoque." />
    {units.length > 0 && <NetworkNavigation current="estoque" />}
    {networkError && <p className="panel-error" role="alert">Não foi possível confirmar a administração da rede. <RetryButton /></p>}
    {!networkError && units.length === 0 && <section className="units-panel" role="status"><h2>Disponível para a administração da rede</h2>
      <p>Esta tela reúne o estoque das filiais para a conta autorizada pela CredMaisPay a administrar a rede.</p>
      <p><Link className="button-primary" href="/unidades">Voltar para Minhas unidades</Link></p></section>}
    {errorText && <p className="form-error" role="alert">{errorText}</p>}
    {params.enviada && <p className="info-banner" role="status">Transferência registrada. As peças saíram da origem e aguardam a confirmação da unidade de destino.</p>}
    {params.cancelada && <p className="info-banner" role="status">Transferência cancelada. As peças voltaram para a origem.</p>}

    {units.length > 0 && <>
      <section className="units-panel" aria-labelledby="stock-search-title"><h2 id="stock-search-title">Buscar produto</h2>
        <form method="get" className="unit-filter-form">
          <label className="store-filter-field" htmlFor="stock-q">Nome ou SKU<input id="stock-q" name="q" defaultValue={search} maxLength={80} /></label>
          <button className="button-secondary" type="submit">Buscar</button>
        </form>
      </section>

      {stock.error ? <p className="panel-error" role="alert">Não foi possível carregar o estoque da rede. <RetryButton /></p>
        : products.length === 0 ? <section className="units-panel" role="status"><p>{search ? "Nenhum produto com controle de estoque encontrado." : "Nenhum produto com controle de estoque nas unidades. Publique produtos da Matriz em Catálogo e ative o controle de estoque."}</p></section>
        : <ul className="store-result-list">{products.map((product) => {
          const variants = product.units.flatMap((unit) => unit.variants).filter((variant, index, list) => list.findIndex((item) => item.key === variant.key) === index);
          const sources = product.units.filter((unit) => unit.stock_qty > 0);
          return <li key={product.key} className="units-panel">
            <h3>{product.name}{product.sku ? <small> · {product.sku}</small> : null}</h3>
            <TableScroll label={`Saldo de ${product.name} por unidade`}><table className="data-table"><caption className="sr-only">Saldo de {product.name} por unidade</caption>
              <thead><tr><th scope="col">Unidade</th><th scope="col">Saldo</th>{variants.length > 0 && <th scope="col">Por variação</th>}</tr></thead>
              <tbody>{product.units.map((unit) => <tr key={unit.store_id}>
                <td data-label="Unidade">{name.get(unit.store_id) ?? "Unidade"}{unit.active ? "" : " (produto inativo)"}</td>
                <td data-label="Saldo" className={unit.stock_qty <= 0 ? "text-[var(--bad)]" : undefined}>{unit.stock_qty}</td>
                {variants.length > 0 && <td data-label="Por variação">{unit.variants.map((variant) => `${variantLabel(variant.attributes ?? {})}: ${variant.stock_qty}`).join(" · ") || "—"}</td>}
              </tr>)}</tbody>
            </table></TableScroll>
            {product.units.length < 2 ? <p className="status-explainer">Para transferir, o produto precisa estar no catálogo de outra unidade. Publique pela tela Catálogo.</p>
              : sources.length === 0 ? <p className="status-explainer">Nenhuma unidade tem saldo para enviar.</p>
              : <div><ModalAction key={randomUUID()} label="Transferir estoque" subtitle={product.name} triggerClassName="chronicle-button" wide>
              <form action={createNetworkStockTransfer} className="form-grid">
                <input type="hidden" name="produto" value={product.key} /><input type="hidden" name="q" value={search} />
                <div className="form-field"><label htmlFor={`from-${product.key}`}>Sai de</label><select id={`from-${product.key}`} name="origem" required defaultValue="">
                  <option value="" disabled>Escolha</option>{sources.map((unit) => <option key={unit.store_id} value={unit.store_id}>{name.get(unit.store_id)} ({unit.stock_qty})</option>)}</select></div>
                <div className="form-field"><label htmlFor={`to-${product.key}`}>Vai para</label><select id={`to-${product.key}`} name="destino" required defaultValue="">
                  <option value="" disabled>Escolha</option>{product.units.map((unit) => <option key={unit.store_id} value={unit.store_id}>{name.get(unit.store_id)}</option>)}</select></div>
                {variants.length > 0 && <div className="form-field"><label htmlFor={`var-${product.key}`}>Variação</label><select id={`var-${product.key}`} name="variacao" required defaultValue="">
                  <option value="" disabled>Escolha</option>{variants.map((variant) => <option key={variant.key} value={variant.key}>{variantLabel(variant.attributes ?? {})}</option>)}</select></div>}
                <div className="form-field"><label htmlFor={`qty-${product.key}`}>Quantidade</label><input id={`qty-${product.key}`} name="quantidade" type="number" min={1} max={10000} step={1} defaultValue={1} required inputMode="numeric" /></div>
                <div className="form-field form-field-wide"><label htmlFor={`note-${product.key}`}>Observação (opcional)</label><input id={`note-${product.key}`} name="observacao" maxLength={280} placeholder="Ex.: cliente aguardando na filial" /></div>
                <div className="inline-actions"><PendingSubmit className="button-primary" pendingLabel="Enviando…">Enviar peças</PendingSubmit></div>
              </form></ModalAction></div>}
          </li>;
        })}</ul>}

      <section className="units-panel" aria-labelledby="transfers-title" id="transferencias"><h2 id="transfers-title">Transferências recentes</h2>
        {transfers.error ? <p className="panel-error" role="alert">Não foi possível carregar as transferências. <RetryButton /></p>
          : recent.length === 0 ? <p>Nenhuma transferência registrada.</p>
          : <ul className="store-result-list">{recent.map((item) => <li key={item.id} className="inline-actions">
            <span><strong>{item.quantity} × {item.product_name}</strong>{item.variant_attributes ? ` · ${variantLabel(item.variant_attributes)}` : ""}
              <small className="block">{name.get(item.from_store_id) ?? "Unidade"} → {name.get(item.to_store_id) ?? "Unidade"} · {STATUS[item.status] ?? item.status} · {formatDateTime(item.finished_at ?? item.created_at)}{item.note ? ` · ${item.note}` : ""}</small></span>
            {item.status === "em_transito" && <ConfirmAction action={cancelNetworkStockTransfer} hidden={{ transfer_id: item.id }} label="Cancelar envio"
              warning="As peças voltam para o saldo da unidade de origem." confirmLabel="Cancelar envio" />}
          </li>)}</ul>}
      </section>
    </>}
  </div>;
}
