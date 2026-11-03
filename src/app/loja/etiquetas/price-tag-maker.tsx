"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { calculateInstallmentTerms, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { parseMoneyCents } from "@/lib/ui/money";

type Product = { name: string; price_cents: number; entry_cents: number; installment_count: number; payment_frequency: string };
type Tag = { name: string; priceCents: number; entryCents: number; count: number; frequency: PaymentFrequency };
const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const toCents = (value: string) => { const cents = parseMoneyCents(value); return Number.isFinite(cents) ? cents : 0; };
const UNIT: Record<PaymentFrequency, string> = { monthly: "", fortnightly: " quinzenais", weekly: " semanais" };

/** Builds price tags (several per A4 sheet) or one big poster with the installment price. */
export function PriceTagMaker({ storeName, rates, products }: { storeName: string; rates: { monthly_bps: number; weekly_bps: number; fortnightly_bps: number }; products: Product[] }) {
  const [tags, setTags] = useState<Tag[]>([]);
  const [name, setName] = useState(""); const [price, setPrice] = useState(""); const [entry, setEntry] = useState("0"); const [count, setCount] = useState("10");
  const [frequency, setFrequency] = useState<PaymentFrequency>("monthly");
  const [big, setBig] = useState(false);
  const rate = (value: PaymentFrequency) => value === "weekly" ? rates.weekly_bps : value === "fortnightly" ? rates.fortnightly_bps : rates.monthly_bps;
  const terms = (tag: Tag) => { try { return calculateInstallmentTerms({ saleAmountCents: tag.priceCents, entryCents: tag.entryCents, count: tag.count, rateBps: rate(tag.frequency) }); } catch { return null; } };
  const add = (tag: Tag) => { if (tag.name && tag.priceCents > tag.entryCents) setTags((current) => [...current, tag].slice(0, 24)); };

  return <>
    <section className="detail-card no-print decision-form">
      <h2>Nova etiqueta</h2>
      {products.length > 0 && <div className="form-field"><label>Usar um produto salvo</label><select defaultValue="" onChange={(event) => { const product = products[Number(event.target.value)]; if (product) add({ name: product.name, priceCents: product.price_cents, entryCents: product.entry_cents, count: product.installment_count, frequency: product.payment_frequency as PaymentFrequency }); event.target.value = ""; }}><option value="">Escolha para adicionar…</option>{products.map((product, index) => <option key={product.name + index} value={index}>{product.name}</option>)}</select></div>}
      <div className="form-grid">
        <div className="form-field"><label>Produto</label><input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder="Ex.: Óculos completo" /></div>
        <div className="form-field"><label>Preço à vista (R$)</label><input value={price} onChange={(event) => setPrice(event.target.value)} inputMode="decimal" /></div>
        <div className="form-field"><label>Entrada (R$)</label><input value={entry} onChange={(event) => setEntry(event.target.value)} inputMode="decimal" /></div>
        <div className="form-field"><label>Parcelas</label><select value={count} onChange={(event) => setCount(event.target.value)}>{Array.from({ length: 24 }, (_, index) => <option key={index} value={index + 1}>{index + 1}x</option>)}</select></div>
        <div className="form-field"><label>Pagamento</label><select value={frequency} onChange={(event) => setFrequency(event.target.value as PaymentFrequency)}><option value="monthly">Mensal</option><option value="fortnightly">Quinzenal</option><option value="weekly">Semanal</option></select></div>
      </div>
      <div className="inline-actions">
        <button className="button-primary" type="button" onClick={() => { add({ name: name.trim(), priceCents: toCents(price), entryCents: toCents(entry), count: Number(count), frequency }); setName(""); setPrice(""); }}>Adicionar etiqueta</button>
        <label className="cancel-confirm"><input type="checkbox" checked={big} onChange={(event) => setBig(event.target.checked)} /> Cartaz grande (1 por folha)</label>
        {tags.length > 0 && <button className="button-secondary" type="button" onClick={() => window.print()}><Printer size={14} /> Imprimir</button>}
        {tags.length > 0 && <button className="table-link" type="button" onClick={() => setTags([])}>Limpar</button>}
      </div>
    </section>
    <div className={big ? "price-posters" : "price-tags"}>{tags.map((tag, index) => {
      const result = terms(tag);
      return <article key={index} className={big ? "price-poster" : "price-tag"}>
        <span className="price-tag-store">{storeName}</span>
        <strong className="price-tag-name">{tag.name}</strong>
        {result ? <><span className="price-tag-installments">{tag.entryCents > 0 ? `${money(tag.entryCents)} + ` : ""}{tag.count}x{UNIT[tag.frequency]} de</span><span className="price-tag-value">{money(result.installmentCents)}</span><span className="price-tag-cash">no carnê · à vista {money(tag.priceCents)} · total a prazo {money(result.totalCents + tag.entryCents)}</span></> : <span>Confira os valores</span>}
        <span className="price-tag-foot">Crediário CredMaisPay · sujeito a análise</span>
        <button className="table-link no-print" type="button" onClick={() => setTags((current) => current.filter((_, position) => position !== index))}>Remover</button>
      </article>;
    })}</div>
  </>;
}
