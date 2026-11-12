"use client";

import { useState } from "react";
import Link from "next/link";
import { BookOpen, Printer } from "lucide-react";
import { calculateInstallmentTerms, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { parseMoneyCents } from "@/lib/ui/money";

type Product = { name: string; price_cents: number; entry_cents: number; installment_count: number; payment_frequency: string };
type Layout = "parcelado" | "avista" | "promo";
type Tag = { name: string; priceCents: number; entryCents: number; count: number; frequency: PaymentFrequency; layout?: Layout };
const LAYOUTS: [Layout, string][] = [["parcelado", "Parcelado"], ["avista", "Preço grande"], ["promo", "Promoção"]];
const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const UNIT: Record<PaymentFrequency, string> = { monthly: "", fortnightly: " quinzenais", weekly: " semanais" };

export function PriceTagMaker({ storeName, rates, products, maxInstallments }: { storeName: string; rates: { monthly_bps: number; weekly_bps: number; fortnightly_bps: number }; products: Product[]; maxInstallments: number }) {
  const [tags, setTags] = useState<Tag[]>([]);
  const [name, setName] = useState(""); const [price, setPrice] = useState(""); const [entry, setEntry] = useState("0"); const [count, setCount] = useState(String(Math.min(10, maxInstallments)));
  const [frequency, setFrequency] = useState<PaymentFrequency>("monthly"), [big, setBig] = useState(false), [error, setError] = useState(""), [layout, setLayout] = useState<Layout>("parcelado");
  const rate = (value: PaymentFrequency) => value === "weekly" ? rates.weekly_bps : value === "fortnightly" ? rates.fortnightly_bps : rates.monthly_bps;
  const terms = (tag: Tag) => { try { return calculateInstallmentTerms({ saleAmountCents: tag.priceCents, entryCents: tag.entryCents, count: tag.count, rateBps: rate(tag.frequency) }); } catch { return null; } };
  const add = (tag: Tag) => {
    setError("");
    if (tags.length >= 24) { setError("Limite de 24 etiquetas atingido. Remova uma etiqueta ou imprima antes de preparar outra lista."); return false; }
    if (!tag.name.trim() || !Number.isSafeInteger(tag.priceCents) || !Number.isSafeInteger(tag.entryCents) || tag.priceCents <= 0 || tag.entryCents < 0 || tag.entryCents >= tag.priceCents) { setError("Informe o produto, um preço positivo e uma entrada menor que o preço à vista."); return false; }
    if (!Object.hasOwn(UNIT, tag.frequency) || !Number.isInteger(tag.count) || tag.count < 1 || tag.count > maxInstallments || !terms(tag)) { setError(`Confira os valores e escolha de 1 a ${maxInstallments} parcelas.`); return false; }
    setTags(current => [...current, { ...tag, layout: tag.layout ?? layout }]); return true;
  };
  const draft: Tag = { name: name.trim(), priceCents: parseMoneyCents(price), entryCents: parseMoneyCents(entry), count: Number(count), frequency, layout };
  const draftTerms = draft.name && draft.priceCents > 0 && draft.entryCents >= 0 && draft.entryCents < draft.priceCents ? terms(draft) : null;
  // Same content on the live preview and on the printed sheet; the layout only changes what is biggest.
  const tagBody = (tag: Tag, result: ReturnType<typeof terms>) => <><span className="price-tag-store">{storeName}</span>{tag.layout === "promo" && <span className="price-tag-badge">Oferta</span>}<strong className="price-tag-name">{tag.name}</strong>{result ? tag.layout === "avista"
    ? <><span className="price-tag-installments">À vista</span><span className="price-tag-value">{money(tag.priceCents)}</span><span className="price-tag-cash">ou {tag.entryCents > 0 ? `${money(tag.entryCents)} + ` : ""}{tag.count}x{UNIT[tag.frequency]} de {money(result.installmentCents)} no carnê · total a prazo {money(result.totalCents + tag.entryCents)}</span></>
    : <><span className="price-tag-installments">{tag.entryCents > 0 ? `${money(tag.entryCents)} + ` : ""}{tag.count}x{UNIT[tag.frequency]} de</span><span className="price-tag-value">{money(result.installmentCents)}</span><span className="price-tag-cash">no carnê · à vista {money(tag.priceCents)} · total a prazo {money(result.totalCents + tag.entryCents)}</span></> : <span>Confira os valores</span>}<span className="price-tag-foot">Crediário CredMaisPay · sujeito a análise</span></>;
  return <div className="tg-split">
    <section className="ob-card no-print tg-form om-rise">
      <div className="ob-head"><div><h2><span className="tg-step" aria-hidden>1</span> Escolha o produto</h2><p>Produtos salvos: até 100 ativos, por nome. Itens fora das condições atuais precisam ser preenchidos manualmente.</p></div></div>
      {products.length > 0 && <div className="form-field"><label htmlFor="tag-product">Usar produto salvo</label><select id="tag-product" defaultValue="" disabled={tags.length >= 24} onChange={event => { if (!event.target.value) return; const product = products[Number(event.target.value)]; if (product && add({ name: product.name, priceCents: product.price_cents, entryCents: product.entry_cents, count: product.installment_count, frequency: product.payment_frequency as PaymentFrequency })) event.target.value = ""; }}><option value="">Escolha para adicionar…</option>{products.map((product, index) => <option key={product.name + index} value={index}>{product.name}</option>)}</select></div>}
      <div className="ob-head"><h2><span className="tg-step" aria-hidden>2</span> Ou preencha à mão</h2></div>
      <div className="form-grid">
        <div className="form-field"><label htmlFor="tag-name">Produto</label><input id="tag-name" value={name} onChange={event => setName(event.target.value)} maxLength={60} placeholder="Ex.: Óculos completo" /></div>
        <div className="form-field"><label htmlFor="tag-price">Preço à vista (R$)</label><input id="tag-price" value={price} onChange={event => setPrice(event.target.value)} inputMode="decimal" /></div>
        <div className="form-field"><label htmlFor="tag-entry">Entrada (R$)</label><input id="tag-entry" value={entry} onChange={event => setEntry(event.target.value)} inputMode="decimal" /></div>
        <div className="form-field"><label htmlFor="tag-count">Parcelas</label><select id="tag-count" value={count} onChange={event => setCount(event.target.value)}>{Array.from({ length: maxInstallments }, (_, index) => <option key={index} value={index + 1}>{index + 1}x</option>)}</select></div>
        <div className="form-field"><label htmlFor="tag-frequency">Pagamento</label><select id="tag-frequency" value={frequency} onChange={event => setFrequency(event.target.value as PaymentFrequency)}><option value="monthly">Mensal</option><option value="fortnightly">Quinzenal</option><option value="weekly">Semanal</option></select></div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="inline-actions"><button className="ob-btn is-dark" type="button" disabled={tags.length >= 24} onClick={() => { if (add({ ...draft, name: draft.name })) { setName(""); setPrice(""); } }}>Adicionar etiqueta</button><label className="cancel-confirm"><input type="checkbox" checked={big} onChange={event => setBig(event.target.checked)} />Cartaz grande (1 por folha)</label></div>
      <fieldset className="tg-layouts"><legend>Modelo da etiqueta</legend><div className="ob-chips">{LAYOUTS.map(([key, label]) => <label key={key} className={`ob-chip${layout === key ? " is-on" : ""}`}><input className="screen-reader-only" type="radio" name="tag-layout" value={key} checked={layout === key} onChange={() => setLayout(key)} />{label}</label>)}</div><small>Vale para as próximas etiquetas adicionadas; as já preparadas mantêm o modelo.</small></fieldset>
      {draftTerms && <div className="tg-preview om-rise" aria-live="polite"><small>{big ? "Prévia do cartaz A4, em tamanho reduzido" : "Prévia em tamanho real: cerca de 9 cm de largura, duas por linha na folha A4"}</small>
        <div className={`tg-preview-frame${big ? " is-poster" : ""}`}><article className={`${big ? "price-poster" : "price-tag"} is-${draft.layout}`} aria-label={`Prévia: ${draft.count}x${UNIT[draft.frequency]} de ${money(draftTerms.installmentCents)}, à vista ${money(draft.priceCents)}`}>{tagBody(draft, draftTerms)}</article></div></div>}
    </section>
    <section className="ob-card tg-sheet om-rise">
      <div className="ob-head no-print"><div><h2><span className="tg-step" aria-hidden>3</span> Confira e imprima</h2><p role="status">{tags.length} de 24 etiquetas preparadas. Esta lista fica somente nesta tela; imprimir não salva no cadastro.</p></div>
        {tags.length > 0 && <button className="ob-btn is-dark" type="button" onClick={() => window.print()}><Printer size={16} aria-hidden />Imprimir {tags.length}</button>}</div>
      {!tags.length && <div className="tg-empty no-print">
        <div className="tg-ghosts om-stagger" aria-hidden>{[0, 1, 2].map(index => <span key={index}><i /><i /><b /><i /></span>)}</div>
        <p className="ob-quiet">A folha aparece aqui: cada etiqueta mostra a parcela em destaque, o preço à vista e o total a prazo. Escolha um produto salvo ou preencha à mão.</p>
        <Link className="ob-chip" href="/loja/tutorial/etiquetas"><BookOpen size={14} aria-hidden /> Guia: etiquetas e cartazes</Link>
      </div>}
      <div className={big ? "price-posters" : "price-tags"}>{tags.map((tag, index) => {
        const result = terms(tag);
        return <article key={index} className={`${big ? "price-poster" : "price-tag"} is-${tag.layout ?? "parcelado"} om-rise`}>{tagBody(tag, result)}<button className="button-secondary no-print" type="button" aria-label={`Remover etiqueta ${index + 1}: ${tag.name}`} onClick={() => setTags(current => current.filter((_, position) => position !== index))}>Remover etiqueta</button></article>;
      })}</div>
      {tags.length > 0 && <details className="no-print"><summary className="disclosure-button">Limpar todas as etiquetas</summary><div className="complete-editor mt-3"><p>Remove as etiquetas preparadas nesta tela. Os produtos cadastrados são preservados.</p><button className="button-secondary" type="button" onClick={() => { setTags([]); setError(""); }}>Confirmar: limpar lista de etiquetas</button></div></details>}
    </section>
  </div>;
}
