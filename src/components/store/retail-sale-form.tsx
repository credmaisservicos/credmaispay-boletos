"use client";

import { useActionState, useMemo, useRef, useState } from "react";
import { Plus, Printer, Trash2 } from "lucide-react";
import { createRetailSale, type RetailActionState } from "@/app/actions/retail-sales";
import { findRetailCatalogMatches, mergeRetailSaleRows } from "@/lib/store/retail-sales.mjs";

type Variant = { id: string; sku: string | null; attributes: Record<string, string>; price_cents: number | null; stock_qty: number };
export type RetailProduct = { id: string; name: string; sku: string | null; barcode: string | null; price_cents: number; track_stock: boolean; stock_qty: number; kind: string; variants: Variant[] };
type Row = { key: string; productId: string; variantId: string; quantity: string };

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const variantName = (variant: Variant) => Object.entries(variant.attributes).filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`).join(" · ") || "Variação";

export function RetailReceiptPrintButton() {
  return <button className="button-secondary no-print" type="button" onClick={() => window.print()}><Printer size={16} aria-hidden="true" /> Imprimir comprovante</button>;
}

export function RetailSaleForm({ products, requestKey }: { products: RetailProduct[]; requestKey: string }) {
  const [state, action, pending] = useActionState(createRetailSale, {} as RetailActionState);
  const [stableRequestKey] = useState(requestKey);
  const [rows, setRows] = useState<Row[]>([{ key: "item-1", productId: "", variantId: "", quantity: "1" }]);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogMessage, setCatalogMessage] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const catalogSearchRef = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => findRetailCatalogMatches(products, catalogSearch), [products, catalogSearch]);
  const items = mergeRetailSaleRows(rows).map(({ productId, variantId, quantity }) => ({ product_id: productId, variant_id: variantId, quantity }));
  const preview = useMemo(() => rows.reduce((total, row) => {
    const product = products.find(item => item.id === row.productId);
    const variant = product?.variants.find(item => item.id === row.variantId);
    const price = variant?.price_cents ?? product?.price_cents ?? 0;
    const quantity = Number(row.quantity);
    return total + (Number.isSafeInteger(quantity) && quantity > 0 ? price * quantity : 0);
  }, 0), [products, rows]);
  const update = (key: string, patch: Partial<Row>) => setRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row));
  const addCatalogItem = (match: { productId: string; variantId: string | null }) => {
    const product = products.find(item => item.id === match.productId);
    if (!product) return;
    const variantId = match.variantId ?? "";
    if (product.variants.length && !variantId) {
      const existing = rows.find(row => row.productId === product.id && !row.variantId);
      const empty = rows.find(row => !row.productId);
      if (existing) setCatalogMessage(`Selecione a variação de ${product.name} no item da venda.`);
      else if (empty) {
        update(empty.key, { productId: product.id, variantId: "", quantity: "1" });
        setCatalogMessage(`Produto selecionado. Escolha a variação de ${product.name}.`);
      } else if (rows.length < 30) {
        setRows(current => [...current, { key: crypto.randomUUID(), productId: product.id, variantId: "", quantity: "1" }]);
        setCatalogMessage(`Produto selecionado. Escolha a variação de ${product.name}.`);
      } else setCatalogMessage("A venda atingiu o limite de 30 itens.");
      setCatalogSearch("");
      catalogSearchRef.current?.focus();
      return;
    }

    const variant = product.variants.find(item => item.id === variantId);
    const existing = rows.find(row => row.productId === product.id && row.variantId === variantId);
    const currentQuantity = existing ? Number(existing.quantity) || 0 : 0;
    const nextQuantity = currentQuantity + 1;
    const maxQuantity = product.track_stock ? (variant?.stock_qty ?? product.stock_qty) : 100_000;
    if (nextQuantity > maxQuantity) {
      setCatalogMessage(product.track_stock ? `Estoque insuficiente para adicionar ${product.name}.` : "A quantidade máxima por item é 100.000.");
      return;
    }
    if (existing) update(existing.key, { quantity: String(nextQuantity) });
    else {
      const empty = rows.find(row => !row.productId);
      if (empty) update(empty.key, { productId: product.id, variantId, quantity: "1" });
      else if (rows.length < 30) setRows(current => [...current, { key: crypto.randomUUID(), productId: product.id, variantId, quantity: "1" }]);
      else {
        setCatalogMessage("A venda atingiu o limite de 30 itens.");
        return;
      }
    }
    setCatalogSearch("");
    setCatalogMessage(`${product.name}${variant ? `, ${variantName(variant)}` : ""} adicionado. Quantidade: ${nextQuantity}.`);
    catalogSearchRef.current?.focus();
  };
  const submitSearch = () => {
    const exact = matches.filter(match => match.exactCode);
    if (exact.length === 1) addCatalogItem(exact[0]);
    else setCatalogMessage(matches.length ? "Escolha o produto correspondente na lista." : "Nenhum produto encontrado.");
  };

  if (!products.length) return <p className="ob-ghost">Cadastre e ative um produto em Produtos para iniciar uma venda paga.</p>;
  return <form action={action} className="retail-sale-form">
    <input type="hidden" name="request_key" value={stableRequestKey} />
    <input type="hidden" name="items" value={JSON.stringify(items)} />
    <fieldset className="retail-form-section"><legend>Itens da venda</legend>
      <div className="retail-catalog-lookup">
        <label htmlFor="retail-catalog-search">Buscar produto ou ler código de barras</label>
        <input ref={catalogSearchRef} id="retail-catalog-search" type="search" value={catalogSearch} autoComplete="off" aria-describedby="retail-catalog-help" aria-controls="retail-catalog-results" onChange={event => { setCatalogSearch(event.target.value); setCatalogMessage(""); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); submitSearch(); } }} placeholder="Nome, SKU ou código de barras" />
        <small id="retail-catalog-help">Depois de escanear, pressione Enter. Variações sem código devem ser escolhidas no item.</small>
        {matches.length > 0 && <ul id="retail-catalog-results" className="retail-catalog-results" aria-label="Produtos encontrados">
          {matches.map((match, index) => {
            const product = products.find(item => item.id === match.productId)!;
            const variant = product.variants.find(item => item.id === match.variantId);
            const description = variant ? `${product.name} · ${variantName(variant)}` : product.name;
            const codes = [variant?.sku ? `SKU ${variant.sku}` : null, product.barcode ? `Código ${product.barcode}` : null, product.sku && product.sku !== variant?.sku ? `SKU ${product.sku}` : null].filter(Boolean);
            return <li key={`${match.productId}:${match.variantId ?? ""}:${index}`}><button type="button" aria-label={product.variants.length && !variant ? `Selecionar ${product.name} e depois escolher a variação` : `Adicionar ${description}`} onClick={() => addCatalogItem(match)}>
              <span><strong>{description}</strong><small>{codes.length ? `${codes.join(" · ")} · ` : ""}{product.track_stock ? `Estoque ${variant?.stock_qty ?? product.stock_qty}` : "Sem controle de estoque"}</small></span>
              <span>{money(variant?.price_cents ?? product.price_cents)}</span>
            </button></li>;
          })}
        </ul>}
        <p className="retail-catalog-status" role="status" aria-live="polite">{catalogMessage}</p>
      </div>
      <div className="retail-sale-items">
        {rows.map((row, index) => {
          const product = products.find(item => item.id === row.productId);
          return <div className="retail-sale-item" key={row.key}>
            <label><span>Produto {index + 1}</span><select required value={row.productId} onChange={event => update(row.key, { productId: event.target.value, variantId: "" })}>
              <option value="">Escolha no catálogo</option>
              {products.map(item => <option key={item.id} value={item.id} disabled={item.track_stock && item.variants.length === 0 && item.stock_qty <= 0}>{item.name} · {money(item.price_cents)}{item.track_stock && item.variants.length === 0 ? ` · estoque ${item.stock_qty}` : ""}</option>)}
            </select></label>
            {product?.variants.length ? <label><span>Variação</span><select required value={row.variantId} onChange={event => update(row.key, { variantId: event.target.value })}>
              <option value="">Escolha a variação</option>
              {product.variants.map(variant => <option key={variant.id} value={variant.id} disabled={product.track_stock && variant.stock_qty <= 0}>{variantName(variant)} · {money(variant.price_cents ?? product.price_cents)}{product.track_stock ? ` · estoque ${variant.stock_qty}` : ""}</option>)}
            </select></label> : product && <div className="retail-item-price"><span>Preço cadastrado</span><strong>{money(product.price_cents)}</strong>{product.track_stock && <small>Estoque {product.stock_qty}</small>}</div>}
            <label className="retail-quantity"><span>Quantidade</span><input type="number" min="1" max={Math.min(100000, product?.track_stock ? (product.variants.length ? product.variants.find(item => item.id === row.variantId)?.stock_qty ?? 100000 : product.stock_qty) : 100000)} step="1" required value={row.quantity} onChange={event => update(row.key, { quantity: event.target.value })} /></label>
            <button className="icon-action retail-remove-item" type="button" aria-label={`Remover produto ${index + 1}`} disabled={rows.length === 1} onClick={() => setRows(current => current.filter(item => item.key !== row.key))}><Trash2 size={16} aria-hidden="true" /></button>
          </div>;
        })}
      </div>
      <button className="button-secondary retail-add-item" type="button" disabled={rows.length >= 30} onClick={() => setRows(current => [...current, { key: crypto.randomUUID(), productId: "", variantId: "", quantity: "1" }])}><Plus size={16} aria-hidden="true" /> Adicionar item</button>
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
    <div className="retail-submit-row"><p><span>Prévia do total</span><strong>{money(preview)}</strong><small>Valor final conferido pelo catálogo ao registrar.</small></p><button className="ob-btn is-dark" type="submit" disabled={pending || !items.length}>{pending ? "Registrando…" : "Registrar venda paga"}</button></div>
    {state.error && <p className="retail-form-error" role="alert">{state.error}</p>}
  </form>;
}
