"use client";

import { formatCents } from "@/lib/format";
import { useActionState, useEffect, useRef, useState } from "react";
import { Printer, Trash2 } from "lucide-react";
import { createRetailSale, type RetailActionState } from "@/app/actions/retail-sales";
import { mergeRetailSaleRows } from "@/lib/store/retail-sales.mjs";
import { withUnitHeader } from "@/lib/store/active-unit.mjs";
import {
  RETAIL_CATALOG_QUERY_LIMIT, type RetailCatalogMatch, type RetailCatalogPage, type RetailProduct, type RetailVariant,
} from "@/lib/store/retail-catalog";

type Row = { key: string; product: RetailProduct; productId: string; variantId: string; quantity: string };

const variantName = (variant: RetailVariant) => Object.entries(variant.attributes).filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`).join(" · ") || "Variação";
const stockLimit = (product: RetailProduct, variantId: string) => {
  const variant = product.variants.find(item => item.id === variantId);
  return product.track_stock ? Math.min(100000, variant?.stock_qty ?? (product.variants.length ? 100000 : product.stock_qty)) : 100000;
};

async function fetchCatalog<T>(storeId: string, params: URLSearchParams, signal: AbortSignal): Promise<T> {
  const response = await fetch(`/loja/vendas-pagas/catalogo?${params}`, {
    headers: withUnitHeader(undefined, storeId), signal, redirect: "error", cache: "no-store",
  });
  if (!response.ok) throw new Error("Catálogo indisponível.");
  return response.json();
}

export function RetailReceiptPrintButton() {
  return <button className="chronicle-button no-print" type="button" onClick={() => window.print()}><Printer size={16} aria-hidden="true" /> Imprimir comprovante</button>;
}

export function RetailSaleForm({ storeId, requestKey }: { storeId: string; requestKey: string }) {
  const [state, action, pending] = useActionState(createRetailSale, {} as RetailActionState);
  const [stableRequestKey] = useState(requestKey);
  const [rows, setRows] = useState<Row[]>([]);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogMessage, setCatalogMessage] = useState("");
  const [catalogPage, setCatalogPage] = useState<(RetailCatalogPage & { query: string; page: number; forScan: boolean }) | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const catalogSearchRef = useRef<HTMLInputElement>(null);
  const catalogRequest = useRef<AbortController | null>(null);
  const scanQueue = useRef<string[]>([]);
  const scanning = useRef(false);
  const [queuedScans, setQueuedScans] = useState(0);
  const latestRows = useRef<Row[]>([]);
  useEffect(() => () => catalogRequest.current?.abort(), []);

  const items = mergeRetailSaleRows(rows).map(({ productId, variantId, quantity }) => ({ product_id: productId, variant_id: variantId, quantity }));
  const preview = rows.reduce((total, row) => {
    const variant = row.product.variants.find(item => item.id === row.variantId);
    const price = variant?.price_cents ?? row.product.price_cents;
    const quantity = Number(row.quantity);
    return total + (Number.isSafeInteger(quantity) && quantity > 0 ? price * quantity : 0);
  }, 0);
  const saveRows = (change: (current: Row[]) => Row[]) => {
    const next = change(latestRows.current);
    latestRows.current = next;
    setRows(next);
  };
  const update = (key: string, patch: Partial<Row>) => saveRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row));

  const addCatalogItem = async (match: RetailCatalogMatch, signal: AbortSignal) => {
    const product = await fetchCatalog<RetailProduct>(storeId, new URLSearchParams({ produto: match.id }), signal);
    if (signal.aborted) return false;
    const variantId = match.variant?.id ?? "";
    const variant = product.variants.find(item => item.id === variantId);
    if (variantId && !variant) throw new Error("Variação indisponível.");

    const currentRows = latestRows.current;
    const existing = currentRows.find(row => row.productId === product.id && row.variantId === variantId);
    const waiting = variantId ? currentRows.find(row => row.productId === product.id && !row.variantId) : undefined;
    const needsVariant = product.variants.length > 0 && !variantId;
    const nextQuantity = needsVariant ? 1 : (existing ? Number(existing.quantity) || 0 : 0) + 1;
    if (!needsVariant && nextQuantity > stockLimit(product, variantId)) {
      setCatalogMessage(product.track_stock ? `Estoque insuficiente para adicionar ${product.name}.` : "A quantidade máxima por item é 100.000.");
      return false;
    }
    const quantity = String(nextQuantity);
    const replace = existing ?? waiting;
    if (replace) update(replace.key, { product, variantId, quantity });
    else if (currentRows.length < 30) {
      saveRows(current => [...current, { key: crypto.randomUUID(), product, productId: product.id, variantId, quantity }]);
    } else {
      setCatalogMessage("A venda atingiu o limite de 30 itens.");
      return false;
    }

    setCatalogPage(null);
    setCatalogMessage(needsVariant ? `Escolha a variação de ${product.name} no item da venda.`
      : `${product.name}${variant ? `, ${variantName(variant)}` : ""} adicionado. Quantidade: ${nextQuantity}.`);
    catalogSearchRef.current?.focus();
    return true;
  };

  const loadCatalog = async (load: (signal: AbortSignal) => Promise<void>) => {
    catalogRequest.current?.abort();
    const controller = new AbortController();
    catalogRequest.current = controller;
    setCatalogLoading(true);
    setCatalogMessage("");
    try {
      await load(controller.signal);
    } catch {
      if (!controller.signal.aborted) setCatalogMessage("Não foi possível consultar o catálogo. Tente novamente.");
    } finally {
      if (!controller.signal.aborted) setCatalogLoading(false);
    }
  };

  const showCatalogPage = (result: RetailCatalogPage, query: string, page: number, forScan = false) => {
    setCatalogPage({ ...result, query, page, forScan });
    if (!result.matches.length) {
      setCatalogMessage(query.trim() ? "Nenhum produto encontrado." : "Nenhum produto ativo nesta unidade.");
    } else {
      setCatalogMessage(`Página ${page}. Escolha um produto da lista.`);
    }
  };

  const searchCatalog = (query: string, page = 1, forScan = false) => {
    void loadCatalog(async signal => {
      const result = await fetchCatalog<RetailCatalogPage>(storeId, new URLSearchParams({ q: query, pagina: String(page) }), signal);
      if (!signal.aborted) showCatalogPage(result, query, page, forScan);
    });
  };

  const finishScan = () => {
    scanQueue.current.shift();
    setQueuedScans(scanQueue.current.length);
  };

  const processScans = () => {
    if (scanning.current) return;
    scanning.current = true;
    void loadCatalog(async signal => {
      try {
        while (!signal.aborted && scanQueue.current.length) {
          const query = scanQueue.current[0];
          const result = await fetchCatalog<RetailCatalogPage>(storeId, new URLSearchParams({ q: query }), signal);
          if (signal.aborted) return;
          const onlyMatch = result.matches.length === 1 && result.matches[0].exact && !result.hasMore;
          if (!onlyMatch) {
            showCatalogPage(result, query, 1, true);
            break;
          }
          if (!await addCatalogItem(result.matches[0], signal)) break;
          finishScan();
        }
      } finally {
        scanning.current = false;
      }
    });
  };

  const scanCode = (value: string) => {
    const query = value.trim();
    if (!query) return;
    setCatalogSearch("");
    const alreadyQueued = scanQueue.current.length > 0;
    scanQueue.current.push(query);
    setQueuedScans(scanQueue.current.length);
    if (!alreadyQueued) processScans();
  };

  const changeSearch = (value: string) => {
    setCatalogSearch(value);
    if (scanning.current || catalogPage?.forScan) return;
    catalogRequest.current?.abort();
    setCatalogLoading(false);
    setCatalogPage(null);
    setCatalogMessage("");
  };

  return <form action={action} className="retail-sale-form">
    <input type="hidden" name="request_key" value={stableRequestKey} />
    <input type="hidden" name="items" value={JSON.stringify(items)} />
    <fieldset className="retail-form-section"><legend>Itens da venda</legend>
      <div className="retail-catalog-lookup">
        <label htmlFor="retail-catalog-search">Buscar produto ou ler código de barras</label>
        <div className="retail-catalog-controls">
          <input ref={catalogSearchRef} id="retail-catalog-search" type="search" value={catalogSearch} maxLength={RETAIL_CATALOG_QUERY_LIMIT}
            autoComplete="off" aria-describedby="retail-catalog-help" aria-controls="retail-catalog-results"
            onChange={event => changeSearch(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); scanCode(event.currentTarget.value); }
            }} placeholder="Nome, SKU ou código de barras" />
          <button className="chronicle-button" type="button" onClick={() => searchCatalog(catalogSearch)} disabled={catalogLoading || catalogPage?.forScan}>
            {catalogSearch.trim() ? "Buscar" : "Ver catálogo"}
          </button>
        </div>
        <small id="retail-catalog-help">Pressione Enter após a leitura. Para buscar por nome, digite e selecione Buscar.</small>
        <div id="retail-catalog-results" aria-busy={catalogLoading}>
          {catalogPage && catalogPage.matches.length > 0 && <ul className="retail-catalog-results" aria-label="Produtos encontrados">
            {catalogPage.matches.map(match => {
              const variant = match.variant;
              const description = variant ? `${match.name} · ${variantName(variant)}` : match.name;
              const codes = [variant?.sku ? `SKU ${variant.sku}` : null, match.barcode ? `Código ${match.barcode}` : null, match.sku && match.sku !== variant?.sku ? `SKU ${match.sku}` : null].filter(Boolean);
              return <li key={`${match.id}:${variant?.id ?? ""}`}><button type="button" aria-label={`Selecionar ${description}`}
                disabled={catalogLoading} onClick={() => void loadCatalog(async signal => {
                  if (!await addCatalogItem(match, signal)) return;
                  if (catalogPage.forScan) finishScan();
                  else setCatalogSearch("");
                })}>
                <span><strong>{description}</strong>{codes.length > 0 && <small>{codes.join(" · ")}</small>}</span>
                <span>{formatCents(variant?.price_cents ?? match.price_cents)}</span>
              </button></li>;
            })}
          </ul>}
          {catalogPage && (catalogPage.page > 1 || catalogPage.hasMore) && <nav className="retail-catalog-controls" aria-label="Paginação do catálogo da venda">
            <button className="chronicle-button" type="button" disabled={catalogLoading || catalogPage.page === 1}
              onClick={() => searchCatalog(catalogPage.query, catalogPage.page - 1, catalogPage.forScan)}>Anteriores</button>
            <button className="chronicle-button" type="button" disabled={catalogLoading || !catalogPage.hasMore}
              onClick={() => searchCatalog(catalogPage.query, catalogPage.page + 1, catalogPage.forScan)}>Próximos</button>
          </nav>}
        </div>
        <p className="retail-catalog-status" role="status">{catalogLoading ? "Consultando catálogo…" : catalogMessage}</p>
        {queuedScans > 0 && <div className="retail-catalog-controls">
          <small>{queuedScans} leitura(s) aguardando processamento.</small>
          {!catalogLoading && <>
            {!catalogPage?.forScan && <button className="chronicle-button" type="button" onClick={processScans}>Continuar leituras</button>}
            <button className="chronicle-button" type="button" onClick={() => {
              finishScan();
              setCatalogPage(null);
              setCatalogMessage("Leitura ignorada.");
            }}>Ignorar leitura atual</button>
            {queuedScans > 1 && <button className="chronicle-button" type="button" onClick={() => {
              scanQueue.current = [];
              setQueuedScans(0);
              setCatalogPage(null);
              setCatalogMessage("Leituras pendentes descartadas.");
            }}>Descartar leituras pendentes</button>}
          </>}
        </div>}
      </div>
      <div className="retail-sale-items">
        {rows.map((row, index) => {
          const { product } = row;
          return <div className="retail-sale-item" key={row.key}>
            <div className="retail-item-price"><span>Produto {index + 1}</span><strong>{product.name}</strong></div>
            {product.variants.length ? <label><span>Variação</span><select required disabled={catalogLoading} value={row.variantId} onChange={event => update(row.key, { variantId: event.target.value })}>
              <option value="">Escolha a variação</option>
              {product.variants.map(variant => <option key={variant.id} value={variant.id} disabled={product.track_stock && variant.stock_qty <= 0}>{variantName(variant)} · {formatCents(variant.price_cents ?? product.price_cents)}{product.track_stock ? ` · estoque ${variant.stock_qty}` : ""}</option>)}
            </select></label> : <div className="retail-item-price"><span>Preço cadastrado</span><strong>{formatCents(product.price_cents)}</strong>{product.track_stock && <small>Estoque {product.stock_qty}</small>}</div>}
            <label className="retail-quantity"><span>Quantidade</span><input type="number" min="1" max={stockLimit(product, row.variantId)} step="1" required disabled={catalogLoading} value={row.quantity} onChange={event => update(row.key, { quantity: event.target.value })} /></label>
            <button className="icon-action retail-remove-item" type="button" aria-label={`Remover produto ${index + 1}`} disabled={catalogLoading} onClick={() => saveRows(current => current.filter(item => item.key !== row.key))}><Trash2 size={16} aria-hidden="true" /></button>
          </div>;
        })}
      </div>
    </fieldset>
    <fieldset className="retail-form-section"><legend>Pagamento recebido pela loja</legend>
      <div className="retail-checkout-fields">
        <label><span>Forma de pagamento</span><select name="payment_method" required value={paymentMethod} onChange={event => setPaymentMethod(event.target.value)}><option value="" disabled>Selecione</option><option value="cash">Dinheiro</option><option value="pix">Pix</option><option value="debit_card">Cartão de débito</option><option value="credit_card">Cartão de crédito</option></select></label>
      </div>
      <details className="retail-customer" open={Boolean(state.error && (customerName || customerPhone))}>
        <summary className="disclosure-button">Identificar cliente (opcional)</summary>
        <div className="retail-checkout-fields">
          <label><span>Nome</span><input name="customer_name" maxLength={120} autoComplete="name" value={customerName} onChange={event => setCustomerName(event.target.value)} /></label>
          <label><span>Telefone</span><input name="customer_phone" type="tel" maxLength={30} autoComplete="tel" value={customerPhone} onChange={event => setCustomerPhone(event.target.value)} /></label>
        </div>
      </details>
    </fieldset>
    <div className="retail-submit-row"><p><span>Prévia do total</span><strong>{formatCents(preview)}</strong><small>Valor final conferido pelo catálogo ao registrar.</small></p><button className="chronicle-button" data-primary type="submit" disabled={pending || catalogLoading || queuedScans > 0 || !items.length}>{pending ? "Registrando…" : "Registrar venda paga"}</button></div>
    {state.error && <p className="retail-form-error" role="alert">{state.error}</p>}
  </form>;
}
