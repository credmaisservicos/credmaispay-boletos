"use client";

import { Field } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { BarcodeScanButton } from "@/components/store/barcode-scan";
import { ArrowLeft, Camera, ImagePlus, LoaderCircle, Plus, Star, Trash2 } from "lucide-react";
import { saveCatalogProduct, type ProductFormState } from "@/app/actions/products";
import { PAYMENT_FREQUENCIES, PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { isNicheKey, NICHE_KEYS, PRODUCT_UNITS, UNIT_KEYS, productPhotoUrl, type NicheKey } from "@/lib/store/catalog-fields";
import type { AttributeValues, Niche, ProductKind } from "@/lib/store/niches";
import { compressImage } from "@/lib/ui/image";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { parseMoneyCents } from "@/lib/ui/money";
import "./product-form.css";

export type EditableProduct = {
  id: string; kind: ProductKind; niche: string | null; category: string | null; name: string; brand: string | null; sku: string | null;
  barcode: string | null; unit: string; description: string | null; price_cents: number; cost_cents: number | null; entry_cents: number;
  installment_count: number; payment_frequency: string; attributes: AttributeValues; track_stock: boolean; stock_qty: number; min_stock: number; photo_paths: string[];
  imei_tracked?: boolean;
};
export type EditableVariant = { id: string; attributes: Record<string, string>; sku: string | null; price_cents: number | null; stock_qty: number };
type VariantRow = { key: string; id?: string; attributes: Record<string, string>; sku: string; price: string; stock: string; current?: number };

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_PHOTO = 5 * 1024 * 1024;
const money = (cents?: number | null) => cents === undefined || cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",");

/** Full product or service form: fields change with the niche and the kind. Errors keep everything typed. */
export function ProductForm({ storeId, product, variants = [], defaultNiche, niches, maxInstallments = 12, networkPriceLocked = false, storeSegment }: {
  storeId: string;
  product?: EditableProduct;
  variants?: EditableVariant[];
  defaultNiche: NicheKey | null;
  niches: Partial<Record<NicheKey, Niche>>;
  maxInstallments?: number;
  networkPriceLocked?: boolean;
  storeSegment?: string | null;
}) {
  const [state, action, pending] = useActionState<ProductFormState, FormData>(saveCatalogProduct, {});
  const opticalStore = defaultNiche === "otica";
  const savedNiche = isNicheKey(product?.niche) ? product.niche : null;
  const initialNiche = !opticalStore && savedNiche && niches[savedNiche] ? savedNiche : defaultNiche;
  const initialDefinition = initialNiche ? niches[initialNiche] : undefined;
  const initialKind = product?.kind ?? initialDefinition?.kind ?? "product";
  const [niche, setNiche] = useState<NicheKey | null>(initialNiche);
  const [kind, setKind] = useState<ProductKind>(initialKind);
  const [category, setCategory] = useState(product?.category ?? "");
  const [unit, setUnit] = useState(product?.unit ?? initialDefinition?.unit ?? "un");
  const [attributes, setAttributes] = useState<AttributeValues>(product?.attributes ?? {});
  const [trackStock, setTrackStock] = useState(product?.track_stock ?? (initialKind === "product"));
  const [trackImei, setTrackImei] = useState(product?.imei_tracked ?? false);
  const [rows, setRows] = useState<VariantRow[]>(variants.map((variant) => ({ key: variant.id, id: variant.id, attributes: variant.attributes, sku: variant.sku ?? "", price: money(variant.price_cents), stock: "0", current: variant.stock_qty })));
  const [photos, setPhotos] = useState<string[]>(product?.photo_paths ?? []);
  const [uploading, setUploading] = useState(false);
  const [photoMessage, setPhotoMessage] = useState("");
  // Controlled so the summary beside the form follows what is typed.
  const [nameValue, setNameValue] = useState(product?.name ?? ""), [priceValue, setPriceValue] = useState(money(product?.price_cents)), [entryValue, setEntryValue] = useState(money(product?.entry_cents ?? 0)), [countValue, setCountValue] = useState(String(Math.min(product?.installment_count ?? 6, maxInstallments)));
  const folder = useRef(product?.id ?? crypto.randomUUID());
  const uploadedHere = useRef(new Set<string>());
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!state.error) return;
    const invalid = formRef.current?.querySelector<HTMLElement>(":invalid:is(input, select, textarea)");
    (invalid ?? errorRef.current)?.focus();
  }, [state]);

  const definition = niche ? niches[niche] : undefined;
  const isService = kind === "service";
  const axes = !isService && definition ? definition.variantAxes : [];

  function changeNiche(value: string) {
    const next = isNicheKey(value) ? value : null;
    const nextDefinition = next ? niches[next] : undefined;
    setNiche(nextDefinition ? next : null);
    if (!nextDefinition) { setAttributes({}); setRows([]); return; }
    if (!nextDefinition.categories.includes(category)) setCategory("");
    setAttributes((current) => Object.fromEntries(Object.entries(current).filter(([key]) => nextDefinition.fields.some((item) => item.key === key))));
    setRows((current) => current.map((row) => ({ ...row, attributes: Object.fromEntries(Object.entries(row.attributes).filter(([key, item]) => nextDefinition.variantAxes.find((axis) => axis.key === key)?.options.includes(item))) })));
    if (!product) { setKind(nextDefinition.kind); setUnit(nextDefinition.unit); setTrackStock(nextDefinition.kind === "product"); }
  }
  function changeKind(value: ProductKind) { setKind(value); setTrackStock(value === "product"); if (value === "service") setTrackImei(false); }
  const setAttribute = (key: string, value: string | number | string[] | undefined) => setAttributes((current) => {
    const next = { ...current };
    if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete next[key]; else next[key] = value;
    return next;
  });
  const updateRow = (key: string, patch: Partial<VariantRow>) => setRows((current) => current.map((row) => row.key === key ? { ...row, ...patch } : row));

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const client = createSupabaseBrowserClient();
    if (!client) { setPhotoMessage("Envio de fotos indisponível nesta tela."); return; }
    setUploading(true); setPhotoMessage("");
    const next = [...photos];
    for (const original of Array.from(files).slice(0, 6 - next.length)) {
      const file = await compressImage(original, 1600);
      const ext = TYPES[file.type];
      if (!ext) { setPhotoMessage("Use foto JPG, PNG ou WebP."); continue; }
      if (file.size > MAX_PHOTO) { setPhotoMessage("Foto maior que 5 MB."); continue; }
      const path = `${storeId}/${folder.current}/${crypto.randomUUID()}.${ext}`;
      const { error } = await client.storage.from("product-photos").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
      if (error) { setPhotoMessage("Não foi possível enviar a foto. Tente de novo."); continue; }
      uploadedHere.current.add(path);
      next.push(path);
    }
    if (files.length > 6 - photos.length) setPhotoMessage("Até 6 fotos por produto.");
    setPhotos(next);
    setUploading(false);
  }
  function removePhoto(path: string) {
    setPhotos((current) => current.filter((item) => item !== path));
    // Only files sent now are deleted at once; saved ones stay until the product is saved without them.
    if (uploadedHere.current.has(path)) void createSupabaseBrowserClient()?.storage.from("product-photos").remove([path]);
  }
  const movePhoto = (path: string, to: number) => setPhotos((current) => { const rest = current.filter((item) => item !== path); rest.splice(to, 0, path); return rest; });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  const variantPayload = axes.length ? rows.map((row) => ({ ...(row.id ? { id: row.id } : {}), attributes: row.attributes, sku: row.sku, price: row.price, stock: row.id || trackImei ? 0 : Math.max(0, Math.trunc(Number(row.stock) || 0)) })) : [];
  const priceCents = parseMoneyCents(priceValue), entryCents = Math.max(0, parseMoneyCents(entryValue) || 0);
  const brl = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
  const missing = [...(nameValue.trim().length < 2 ? ["nome"] : []), ...(!(priceCents > 0) ? ["preço"] : [])];
  return <form ref={formRef} onSubmit={submit} className="pf-form">
    {product && <input type="hidden" name="id" value={product.id} />}
    <input type="hidden" name="attributes" value={JSON.stringify(attributes)} />
    <input type="hidden" name="variants" value={JSON.stringify(variantPayload)} />
    <input type="hidden" name="photos" value={JSON.stringify(photos)} />
    <div className="pf-main">

    <section className="chronicle-widget">
      <h2>Dados do catálogo</h2>
      <fieldset className="pf-kind">
        <legend>Tipo de item</legend>
        <div className="ob-chips">
          {(["product", "service"] as const).map((item) => <label key={item} className={`ob-chip${kind === item ? " is-on" : ""}`}>
            <input className="sr-only" type="radio" name="kind" value={item} checked={kind === item} onChange={() => changeKind(item)} />
            {item === "product" ? "Produto" : "Serviço"}
          </label>)}
        </div>
      </fieldset>
      <div className="form-grid">
        <Field htmlFor="p-name" label={<>Nome {isService ? "do serviço" : "do produto"}</>} wide><input id="p-name" name="name" required minLength={2} maxLength={120} value={nameValue} onChange={(event) => setNameValue(event.target.value)} placeholder={isService ? "Ex.: instalação" : opticalStore ? "Ex.: armação de acetato" : niche === "pneus" ? "Ex.: pneu 205/55 R16" : undefined} /></Field>
        <div className="form-field"><label htmlFor="p-niche">Nicho</label>{opticalStore ? <><input id="p-niche" value="Ótica" readOnly /><input type="hidden" name="niche" value="otica" /></> : <select id="p-niche" name="niche" value={niche ?? ""} onChange={(event) => changeNiche(event.target.value)}>
          <option value="">Sem nicho (campos básicos)</option>{NICHE_KEYS.map((key) => {
            const choice = niches[key];
            return choice ? <option key={key} value={key}>{choice.label}</option> : null;
          })}</select>}</div>
        <div className="form-field"><label htmlFor="p-category">Categoria</label>{definition
          ? <select id="p-category" name="category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">Escolha</option>{definition.categories.map((item) => <option key={item}>{item}</option>)}</select>
          : <input id="p-category" name="category" value={category} onChange={(event) => setCategory(event.target.value)} maxLength={80} placeholder="Ex.: acessórios" />}</div>
        {!isService && <Field htmlFor="p-brand" label="Marca"><input id="p-brand" name="brand" list="p-brands" maxLength={80} defaultValue={product?.brand ?? ""} />{definition?.brands && <datalist id="p-brands">{definition.brands.map((brand) => <option key={brand} value={brand} />)}</datalist>}</Field>}
        <Field htmlFor="p-unit" label="Unidade"><select id="p-unit" name="unit" value={unit} onChange={(event) => setUnit(event.target.value)}>{UNIT_KEYS.map((key) => <option key={key} value={key}>{PRODUCT_UNITS[key]}</option>)}</select></Field>
        <div className="pf-identifiers form-field-wide">
          <Field htmlFor="p-sku" label="Código interno (SKU)"><input id="p-sku" name="sku" maxLength={60} defaultValue={product?.sku ?? ""} /></Field>
          {!isService && <div className="form-field">
            <label htmlFor="p-barcode">Código de barras</label>
            <div className="pf-code">
              <input id="p-barcode" name="barcode" inputMode="numeric" maxLength={40} pattern="[0-9A-Za-z\-]{4,40}" defaultValue={product?.barcode ?? ""} />
              <BarcodeScanButton target="p-barcode" className="button-secondary pf-scan" />
            </div>
          </div>}
        </div>
        <Field htmlFor="p-description" label="Descrição (opcional)" wide><textarea id="p-description" name="description" rows={3} maxLength={2000} defaultValue={product?.description ?? ""} /></Field>
      </div>
    </section>

    <section className="chronicle-widget">
      <h2>Preço e parcelamento</h2>
      {networkPriceLocked && <p className="ob-quiet">A Matriz define o preço do produto, das variações e a entrada.</p>}
      <div className="form-grid">
        <Field htmlFor="p-price" label="Preço (R$)"><MoneyInput id="p-price" name="price" required placeholder="1.200,00" value={priceValue} readOnly={networkPriceLocked} onChange={(event) => setPriceValue(event.target.value)} /></Field>
        <Field htmlFor="p-cost" label="Custo interno (R$)"><MoneyInput id="p-cost" name="cost" defaultValue={money(product?.cost_cents)} /></Field>
        <div className="pf-terms form-field-wide">
          <Field htmlFor="p-entry" label="Entrada sugerida (R$)"><MoneyInput id="p-entry" name="entry" value={entryValue} readOnly={networkPriceLocked} onChange={(event) => setEntryValue(event.target.value)} /></Field>
          <Field htmlFor="p-count" label="Parcelas"><select id="p-count" name="installment_count" value={countValue} onChange={(event) => setCountValue(event.target.value)}>{Array.from({ length: maxInstallments }, (_, index) => <option key={index} value={index + 1}>{index + 1}x</option>)}</select></Field>
          <Field htmlFor="p-freq" label="Frequência"><select id="p-freq" name="payment_frequency" defaultValue={product?.payment_frequency ?? "monthly"}>{PAYMENT_FREQUENCIES.map((frequency) => <option key={frequency} value={frequency}>{PAYMENT_FREQUENCY_LABELS[frequency]}</option>)}</select></Field>
        </div>
      </div>
    </section>

    {definition && definition.fields.length > 0 && <details className="chronicle-widget product-disclosure pf-specs" open={Boolean(product || category || opticalStore || niche === "pneus") || undefined}>
      <summary className="disclosure-button">Características ({definition.label})</summary>
      <div className="form-grid">{definition.fields.map((item) => {
        const id = `p-attr-${item.key}`;
        const current = attributes[item.key];
        if (item.type === "multiselect") return <fieldset key={item.key} className="form-field form-field-wide product-checks"><legend>{item.label}</legend>
          {item.options?.map((option) => { const list = Array.isArray(current) ? current : []; return <label key={option}><input type="checkbox" checked={list.includes(option)} onChange={(event) => setAttribute(item.key, event.target.checked ? [...list, option] : list.filter((value) => value !== option))} /> {option}</label>; })}
        </fieldset>;
        if (item.type === "select") return <div key={item.key} className="form-field"><label htmlFor={id}>{item.label}</label><select id={id} value={typeof current === "string" ? current : ""} onChange={(event) => setAttribute(item.key, event.target.value)}><option value="">—</option>{item.options?.map((option) => <option key={option}>{option}</option>)}</select></div>;
        if (item.type === "number") return <div key={item.key} className="form-field"><label htmlFor={id}>{item.label}{item.suffix ? ` (${item.suffix})` : ""}</label><input id={id} type="number" inputMode="decimal" min={item.min} max={item.max} step="any" value={current === undefined ? "" : String(current)} onChange={(event) => setAttribute(item.key, event.target.value === "" ? undefined : Number(event.target.value))} /></div>;
        return <div key={item.key} className="form-field"><label htmlFor={id}>{item.label}</label><input id={id} maxLength={120} value={typeof current === "string" ? current : ""} onChange={(event) => setAttribute(item.key, event.target.value)} /></div>;
      })}</div>
    </details>}

    {!isService && <section className="chronicle-widget">
      <h2>Estoque e variações</h2>
      <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" name="track_stock" value="yes" checked={trackStock} onChange={(event) => { setTrackStock(event.target.checked); if (!event.target.checked) setTrackImei(false); }} /> Controlar estoque deste produto</label>
      {storeSegment === "celulares" && <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" name="imei_tracked" value="yes" checked={trackImei} disabled={!trackStock || isService} onChange={(event) => setTrackImei(event.target.checked)} /> Controlar cada aparelho por IMEI</label>}
      {trackStock && <div className="form-grid">
        {!product && !rows.length && (trackImei ? <input type="hidden" name="initial_stock" value="0" /> : <div className="form-field"><label htmlFor="p-initial">Estoque inicial</label><input id="p-initial" name="initial_stock" type="number" min={0} max={100000} defaultValue="0" inputMode="numeric" /></div>)}
        {trackImei && <p className="form-field-wide text-muted">O saldo começa em zero. Cadastre cada aparelho pelo IMEI para registrar e movimentar o estoque com segurança.</p>}
        <div className="form-field"><label htmlFor="p-min">Estoque mínimo</label><input id="p-min" name="min_stock" type="number" min={0} max={1000000} defaultValue={String(product?.min_stock ?? 0)} inputMode="numeric" /></div>
        {product && !rows.some((row) => row.id) && <p className="form-field text-muted">Estoque atual: {product.stock_qty}. Para mudar, use Movimentar estoque.</p>}
      </div>}
      {axes.length > 0 && <div className="mt-3">
        <h3 className="text-sm font-bold">Variações ({axes.map((axis) => axis.label.toLowerCase()).join(" e ")})</h3>
        <p className="ob-quiet">Cadastre cada combinação disponível. {trackStock ? "O estoque fica em cada variação." : ""}</p>
        {variants.length > 0 && <p className="ob-quiet">Ao salvar, as variações retiradas do cadastro ficam inativas. O histórico é preservado.</p>}
        {rows.map((row, index) => <fieldset key={row.key} className="product-variant-row">
          <legend>Variação {index + 1}</legend>
          <div className="pf-variant-fields">
          {axes.map((axis) => <div key={axis.key} className="form-field"><label htmlFor={`v-${row.key}-${axis.key}`}>{axis.label}</label><select id={`v-${row.key}-${axis.key}`} value={row.attributes[axis.key] ?? ""} onChange={(event) => updateRow(row.key, { attributes: { ...row.attributes, [axis.key]: event.target.value } })}><option value="">—</option>{axis.options.map((option) => <option key={option}>{option}</option>)}</select></div>)}
          <div className="form-field"><label htmlFor={`v-${row.key}-sku`}>SKU</label><input id={`v-${row.key}-sku`} maxLength={60} value={row.sku} onChange={(event) => updateRow(row.key, { sku: event.target.value })} /></div>
          <Field htmlFor={`v-${row.key}-price`} label="Preço próprio (R$)"><MoneyInput id={`v-${row.key}-price`} placeholder="mesmo do produto" value={row.price} readOnly={networkPriceLocked} onChange={(event) => updateRow(row.key, { price: event.target.value })} /></Field>
          {trackStock && (row.id
            ? <p className="form-field text-muted">Estoque: {row.current ?? 0}</p>
            : <div className="form-field"><label htmlFor={`v-${row.key}-stock`}>Estoque inicial</label><input id={`v-${row.key}-stock`} type="number" min={0} max={100000} inputMode="numeric" value={trackImei ? "0" : row.stock} disabled={trackImei} onChange={(event) => updateRow(row.key, { stock: event.target.value })} /></div>)}
          </div>
          <button type="button" className="button-secondary" onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))} aria-label={`Remover variação ${index + 1}`}><Trash2 size={16} aria-hidden /> Remover</button>
        </fieldset>)}
        <button type="button" className="button-secondary mt-2" disabled={rows.length >= 60} onClick={() => setRows((current) => [...current, { key: crypto.randomUUID(), attributes: {}, sku: "", price: "", stock: "0" }])}><Plus size={16} aria-hidden /> Adicionar variação</button>
        {rows.length >= 60 && <p className="ob-quiet" role="status">Limite de 60 variações atingido.</p>}
      </div>}
    </section>}

    <section className="chronicle-widget">
      <h2>Fotos ({photos.length}/6)</h2>
      <p className="text-muted text-xs">A primeira foto é a principal. JPG, PNG ou WebP até 5 MB (fotos grandes são reduzidas antes do envio).</p>
      {photos.length > 0 && <ul className="product-photo-grid">{photos.map((path, index) => <li key={path}>
        {/* eslint-disable-next-line @next/next/no-img-element -- public storage URL, sizes vary per store. */}
        <img src={productPhotoUrl(path)} alt={`Foto ${index + 1}`} />
        <div className="inline-actions">
          {index === 0 ? <span className="status-pill status-approved"><Star size={12} /> Principal</span> : <>
            <button type="button" className="table-link" onClick={() => movePhoto(path, 0)}>Tornar principal</button>
            <button type="button" className="table-link" onClick={() => movePhoto(path, index - 1)} aria-label="Mover para a esquerda"><ArrowLeft size={12} /></button>
          </>}
          <button type="button" className="table-link" onClick={() => removePhoto(path)}>Remover</button>
        </div>
      </li>)}</ul>}
      {photos.length < 6 && <div className="pf-photo-actions">
        <label className="button-secondary pf-file"><Camera size={16} aria-hidden /> Tirar foto<input type="file" accept="image/*" capture="environment" className="sr-only" disabled={uploading} onChange={(event) => { void addPhotos(event.target.files); event.target.value = ""; }} /></label>
        <label className="button-secondary pf-file"><ImagePlus size={16} aria-hidden /> Escolher fotos<input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={uploading} onChange={(event) => { void addPhotos(event.target.files); event.target.value = ""; }} /></label>
        {uploading && <span className="text-muted text-xs" role="status"><LoaderCircle size={14} className="spin" aria-hidden /> Enviando fotos…</span>}
      </div>}
      {photoMessage && <p className="form-error" role="status">{photoMessage}</p>}
    </section>

    </div>
    <aside className="chronicle-widget pf-aside" aria-label="Resumo do cadastro">
      <h2>Resumo</h2>
      <strong className="pf-name">{nameValue.trim() || (isService ? "Nome do serviço" : "Nome do produto")}</strong>
      <span className="pf-price">{priceCents > 0 ? brl(priceCents) : "R$ 0,00"}</span>
      <small>{priceCents > 0 ? `Entrada ${brl(entryCents)} + ${countValue}x no carnê` : "Informe o preço para ver o plano."}</small>
      {missing.length > 0 && <p className="pf-missing" role="status">Falta: {missing.join(", ")}.</p>}
      {state.error && <p className="form-error" role="alert" ref={errorRef} tabIndex={-1}>{state.error}</p>}
      <button className="chronicle-button pf-save" data-primary type="submit" aria-busy={pending} disabled={pending || uploading}>{pending ? "Salvando…" : product ? "Salvar alterações" : isService ? "Cadastrar serviço" : "Cadastrar produto"}</button>
    </aside>
  </form>;
}
