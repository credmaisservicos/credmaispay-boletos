"use client";

import { useState } from "react";
import Link from "next/link";
import { BookOpen, Printer } from "lucide-react";
import { ModalAction } from "@/components/modal-action";
import { calculateInstallmentTerms, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { parseMoneyCents } from "@/lib/ui/money";

type Product = { name: string; price_cents: number; entry_cents: number; installment_count: number; payment_frequency: string };
type Layout = "parcelado" | "avista" | "promo";
type Tag = { name: string; priceCents: number; entryCents: number; count: number; frequency: PaymentFrequency; layout?: Layout };
const LAYOUTS: [Layout, string][] = [["parcelado", "Parcelado"], ["avista", "Preço grande"], ["promo", "Promoção"]];
const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const editableMoney = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const UNIT: Record<PaymentFrequency, string> = { monthly: "", fortnightly: " quinzenais", weekly: " semanais" };

export function PriceTagMaker({ storeName, rates, products, maxInstallments }: { storeName: string; rates: { monthly_bps: number; weekly_bps: number; fortnightly_bps: number }; products: Product[]; maxInstallments: number }) {
  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedProduct, setSelectedProduct] = useState("");
  const [name, setName] = useState(""); const [price, setPrice] = useState(""); const [entry, setEntry] = useState("0"); const [count, setCount] = useState(String(Math.min(10, maxInstallments)));
  const [frequency, setFrequency] = useState<PaymentFrequency | "">("monthly"), [big, setBig] = useState(false), [error, setError] = useState(""), [layout, setLayout] = useState<Layout>("parcelado");
  const rate = (value: PaymentFrequency) => value === "weekly" ? rates.weekly_bps : value === "fortnightly" ? rates.fortnightly_bps : rates.monthly_bps;
  const terms = (tag: Tag) => { try { return calculateInstallmentTerms({ saleAmountCents: tag.priceCents, entryCents: tag.entryCents, count: tag.count, rateBps: rate(tag.frequency) }); } catch { return null; } };
  const add = (tag: Tag) => {
    setError("");
    if (tags.length >= 24) { setError("Limite de 24 etiquetas atingido. Remova uma etiqueta ou imprima antes de preparar outra lista."); return false; }
    if (!tag.name.trim() || !Number.isSafeInteger(tag.priceCents) || !Number.isSafeInteger(tag.entryCents) || tag.priceCents <= 0 || tag.entryCents < 0 || tag.entryCents >= tag.priceCents) { setError("Informe o produto, um preço positivo e uma entrada menor que o preço à vista."); return false; }
    if (!Object.hasOwn(UNIT, tag.frequency) || !Number.isInteger(tag.count) || tag.count < 1 || tag.count > maxInstallments || !terms(tag)) { setError(`Confira os valores e escolha de 1 a ${maxInstallments} parcelas.`); return false; }
    setTags(current => [...current, { ...tag, layout: tag.layout ?? layout }]); return true;
  };
  function fillProduct(value: string) {
    setSelectedProduct(value);
    setError("");
    if (!value) return;
    const product = products[Number(value)];
    if (!product) return;
    setName(product.name);
    setPrice(editableMoney(product.price_cents));
    setEntry(editableMoney(product.entry_cents));
    setCount(Number.isInteger(product.installment_count) && product.installment_count >= 1 && product.installment_count <= maxInstallments ? String(product.installment_count) : "");
    setFrequency(Object.hasOwn(UNIT, product.payment_frequency) ? product.payment_frequency as PaymentFrequency : "");
  }
  const draft: Tag | null = frequency ? { name: name.trim(), priceCents: parseMoneyCents(price), entryCents: parseMoneyCents(entry), count: Number(count), frequency, layout } : null;
  const catalogItem = selectedProduct ? products[Number(selectedProduct)] : undefined;
  const usesCatalogValues = draft && catalogItem && draft.name === catalogItem.name.trim() && draft.priceCents === Number(catalogItem.price_cents) && draft.entryCents === Number(catalogItem.entry_cents) && draft.count === catalogItem.installment_count && draft.frequency === catalogItem.payment_frequency;
  const draftTerms = draft && draft.name && draft.priceCents > 0 && draft.entryCents >= 0 && draft.entryCents < draft.priceCents ? terms(draft) : null;
  // Same content on the live preview and on the printed sheet; the layout only changes what is biggest.
  const tagBody = (tag: Tag, result: ReturnType<typeof terms>) => <><span className="price-tag-store">{storeName}</span>{tag.layout === "promo" && <span className="price-tag-badge">Oferta</span>}<strong className="price-tag-name">{tag.name}</strong>{result ? tag.layout === "avista"
    ? <><span className="price-tag-installments">À vista</span><span className="price-tag-value">{money(tag.priceCents)}</span><span className="price-tag-cash">ou {tag.entryCents > 0 ? `${money(tag.entryCents)} + ` : ""}{tag.count}x{UNIT[tag.frequency]} de {money(result.installmentCents)} no carnê · total a prazo {money(result.totalCents + tag.entryCents)}</span></>
    : <><span className="price-tag-installments">{tag.entryCents > 0 ? `${money(tag.entryCents)} + ` : ""}{tag.count}x{UNIT[tag.frequency]} de</span><span className="price-tag-value">{money(result.installmentCents)}</span><span className="price-tag-cash">no carnê · à vista {money(tag.priceCents)} · total a prazo {money(result.totalCents + tag.entryCents)}</span></> : <span>Confira os valores</span>}<span className="price-tag-foot">Crediário CredCompras · sujeito a análise</span></>;
  return <div className="tg-split">
    <section className="chronicle-widget no-print tg-form">
      <div className="ob-head"><div><h2>Preparar etiqueta</h2><p>Use um produto salvo ou preencha os dados à mão.</p></div></div>
      <form className="tg-editor" onSubmit={event => {
        event.preventDefault();
        if (!draft) { setError("Escolha a frequência do pagamento."); return; }
        if (add(draft)) { setName(""); setPrice(""); setSelectedProduct(""); }
      }}>
      {products.length > 0 ? <div className="form-field"><label htmlFor="tag-product">Preencher pelo catálogo</label><select id="tag-product" value={selectedProduct} onChange={event => fillProduct(event.target.value)} aria-describedby="tag-product-hint"><option value="">Selecione um produto</option>{products.map((product, index) => <option key={product.name + index} value={index}>{product.name}</option>)}</select><small id="tag-product-hint">Até 100 itens ativos. Confira ou ajuste os valores antes de adicionar à folha.</small></div>
        : <p className="ob-quiet">Nenhum produto salvo disponível para selecionar. Preencha os dados à mão.</p>}
      <div className="form-grid">
        <div className="form-field"><label htmlFor="tag-name">Produto</label><input id="tag-name" value={name} onChange={event => setName(event.target.value)} maxLength={60} placeholder="Ex.: Óculos completo" /></div>
        <div className="form-field"><label htmlFor="tag-price">Preço à vista (R$)</label><input id="tag-price" value={price} onChange={event => setPrice(event.target.value)} inputMode="decimal" /></div>
        <div className="form-field"><label htmlFor="tag-entry">Entrada (R$)</label><input id="tag-entry" value={entry} onChange={event => setEntry(event.target.value)} inputMode="decimal" /></div>
        <div className="form-field"><label htmlFor="tag-count">Parcelas</label><select id="tag-count" value={count} onChange={event => setCount(event.target.value)}><option value="" disabled>Escolha até {maxInstallments} parcelas</option>{Array.from({ length: maxInstallments }, (_, index) => <option key={index} value={index + 1}>{index + 1}x</option>)}</select></div>
        <div className="form-field"><label htmlFor="tag-frequency">Frequência</label><select id="tag-frequency" value={frequency} onChange={event => setFrequency(event.target.value as PaymentFrequency)}><option value="" disabled>Escolha a frequência</option><option value="monthly">Mensal</option><option value="fortnightly">Quinzenal</option><option value="weekly">Semanal</option></select></div>
      </div>
      <fieldset className="tg-layouts"><legend>Modelo da etiqueta</legend><div className="ob-chips">{LAYOUTS.map(([key, label]) => <label key={key} className={`ob-chip${layout === key ? " is-on" : ""}`}><input className="screen-reader-only" type="radio" name="tag-layout" value={key} checked={layout === key} onChange={() => setLayout(key)} />{label}</label>)}</div><small>Vale para as próximas etiquetas adicionadas; as já preparadas mantêm o modelo.</small></fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      {tags.length >= 24 && <p className="ob-quiet">A folha atingiu o limite de 24 etiquetas. Remova uma para adicionar outra.</p>}
      <div className="ob-acts"><button className={tags.length ? "button-secondary" : "ob-btn is-dark"} type="submit" disabled={tags.length >= 24}>Adicionar etiqueta</button>{tags.length > 0 && <a className="row-subtle-link inline-flex min-h-11 items-center" href="#folha">Ver folha de impressão</a>}</div>
      </form>
      {draft && draftTerms && <div className="tg-preview"><strong>{usesCatalogValues ? "Valores do catálogo" : "Valores preenchidos manualmente"}</strong><small>{big ? "Prévia reduzida do cartaz A4" : "Prévia da etiqueta. A impressão usa duas por linha."}</small>
        <div className={`tg-preview-frame${big ? " is-poster" : ""}`}><article className={`${big ? "price-poster" : "price-tag"} is-${draft.layout}`} aria-label={`Prévia de ${draft.name}: ${draft.count}x${UNIT[draft.frequency]} de ${money(draftTerms.installmentCents)}, à vista ${money(draft.priceCents)}, total a prazo ${money(draftTerms.totalCents + draft.entryCents)}`}>{tagBody(draft, draftTerms)}</article></div></div>}
    </section>
    <section className="chronicle-widget tg-sheet scroll-mt-24" id="folha">
      <div className="ob-head no-print"><div><h2>Folha de impressão</h2><p role="status">{tags.length} de 24 etiquetas preparadas.</p></div>
        {tags.length > 0 && <button className="ob-btn is-dark" type="button" onClick={() => window.print()}><Printer size={16} aria-hidden />Imprimir folha</button>}</div>
      <label className="cancel-confirm inline-flex min-h-11 items-center no-print"><input type="checkbox" checked={big} onChange={event => setBig(event.target.checked)} />Cartaz grande (1 por folha)</label>
      {!tags.length && <div className="tg-empty no-print">
        <p className="ob-quiet">Adicione uma etiqueta para conferir o preço à vista, as parcelas e o total a prazo antes de imprimir.</p>
        <Link className="ob-chip" href="/loja/tutorial/etiquetas"><BookOpen size={14} aria-hidden /> Guia: etiquetas e cartazes</Link>
      </div>}
      <div className={big ? "price-posters" : "price-tags"}>{tags.map((tag, index) => {
        const result = terms(tag);
        return <article key={index} className={`${big ? "price-poster" : "price-tag"} is-${tag.layout ?? "parcelado"} om-rise`}>{tagBody(tag, result)}<button className="button-secondary no-print" type="button" aria-label={`Remover etiqueta ${index + 1}: ${tag.name}`} onClick={() => setTags(current => current.filter((_, position) => position !== index))}>Remover etiqueta</button></article>;
      })}</div>
      {tags.length > 0 && <div className="no-print">
        <ModalAction label="Limpar todas as etiquetas" tone="danger">
          <p>Esta ação remove as etiquetas preparadas para a folha de impressão.</p>
          <div><button className="button-secondary button-danger" type="button" onClick={() => { setTags([]); setError(""); }}>Confirmar limpeza</button></div>
        </ModalAction>
      </div>}
    </section>
  </div>;
}
