"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { storeCan } from "@/lib/store/permissions";
import { cleanAttributes, cleanVariantAttributes, isNicheKey, NICHES, UNIT_KEYS } from "@/lib/store/niches";
import { parseMoneyCents } from "@/lib/ui/money";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const json = (formData: FormData, key: string): unknown => { try { return JSON.parse(field(formData, key) || "null"); } catch { return undefined; } };
const optional = (value: string) => value || null;

export type ProductFormState = { error?: string };

const variantSchema = z.object({
  id: z.uuid().optional(),
  attributes: z.record(z.string(), z.string()),
  sku: z.string().trim().max(60),
  price: z.string().trim().max(20),
  stock: z.number().int().min(0).max(100_000),
});

const productSchema = z.object({
  kind: z.enum(["product", "service"]),
  niche: z.string().nullable().refine((value) => value === null || isNicheKey(value), "Escolha um nicho da lista."),
  category: z.string().max(80),
  name: z.string().min(2, "Escreva o nome (2 letras ou mais).").max(120),
  brand: z.string().max(80),
  sku: z.string().max(60),
  barcode: z.string().regex(/^([0-9A-Za-z-]{4,40})?$/, "Código de barras: só números e letras (4 a 40)."),
  unit: z.enum(UNIT_KEYS as [string, ...string[]], "Escolha a unidade."),
  description: z.string().max(2000, "Descrição com até 2.000 caracteres."),
  price_cents: z.number("Confira o preço.").int("Confira o preço.").min(1, "Informe o preço.").max(99_999_999_999),
  cost_cents: z.number("Confira o custo.").int("Confira o custo.").min(0).max(99_999_999_999).nullable(),
  entry_cents: z.number("Confira a entrada.").int("Confira a entrada.").min(0),
  installment_count: z.number().int().min(1).max(48),
  payment_frequency: z.enum(["monthly", "weekly", "fortnightly"]),
  track_stock: z.boolean(),
  imei_tracked: z.boolean(),
  initial_stock: z.number("Confira o estoque inicial.").int("Confira o estoque inicial.").min(0, "Estoque inicial não pode ser negativo.").max(100_000),
  min_stock: z.number("Confira o estoque mínimo.").int("Confira o estoque mínimo.").min(0).max(1_000_000),
  photos: z.array(z.string()).max(6, "Até 6 fotos."),
  variants: z.array(variantSchema).max(60, "Até 60 variações."),
}).refine((value) => value.entry_cents < value.price_cents, "A entrada precisa ser menor que o preço.");

/** Creates or updates a product or service with its niche attributes, variants, photos and initial stock. */
export async function saveCatalogProduct(_previous: ProductFormState, formData: FormData): Promise<ProductFormState> {
  const context = await getAccessContext();
  if (!context?.membership?.active || !context.membership.store_id || !storeCan(context.membership, "produtos_editar")) {
    return { error: "Somente o responsável da loja cadastra produtos." };
  }
  const storeId = context.membership.store_id;
  const { data: store, error: storeError } = await context.client.from("stores").select("segment").eq("id", storeId).maybeSingle();
  if (storeError || !store) return { error: "Não foi possível confirmar a categoria desta loja. Atualize e tente novamente." };
  const money = (key: string) => { const value = field(formData, key); return value ? parseMoneyCents(value) : null; };
  const nicheValue = field(formData, "niche") || null;
  const parsed = productSchema.safeParse({
    kind: field(formData, "kind"), niche: nicheValue, category: field(formData, "category"), name: field(formData, "name"),
    brand: field(formData, "brand"), sku: field(formData, "sku"), barcode: field(formData, "barcode"), unit: field(formData, "unit"),
    description: field(formData, "description"), price_cents: money("price") ?? Number.NaN, cost_cents: money("cost"),
    entry_cents: money("entry") ?? 0, installment_count: Number(field(formData, "installment_count")),
    payment_frequency: field(formData, "payment_frequency"), track_stock: field(formData, "track_stock") === "yes",
    imei_tracked: field(formData, "imei_tracked") === "yes",
    initial_stock: Number(field(formData, "initial_stock") || "0"), min_stock: Number(field(formData, "min_stock") || "0"),
    photos: json(formData, "photos") ?? [], variants: json(formData, "variants") ?? [],
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira os dados." };
  const data = parsed.data;
  const niche = isNicheKey(data.niche) ? data.niche : null;
  if (store?.segment === "otica" && niche !== "otica") return { error: "O catálogo desta loja aceita somente produtos e serviços de ótica." };
  if (data.imei_tracked && (store.segment !== "celulares" || data.kind !== "product" || !data.track_stock)) {
    return { error: "O controle de IMEI exige produto com estoque em uma loja de celulares." };
  }
  if (niche && data.category && !NICHES[niche].categories.includes(data.category)) return { error: "Escolha uma categoria da lista do nicho." };
  const attributes = cleanAttributes(niche, json(formData, "attributes") ?? {});
  if (!attributes) return { error: "Confira as características: use as opções da lista." };
  const photoPattern = new RegExp(`^${storeId}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.(jpg|png|webp)$`);
  if (data.photos.some((path) => !photoPattern.test(path)) || new Set(data.photos).size !== data.photos.length) return { error: "Uma foto não pertence a esta loja. Envie de novo." };
  const isService = data.kind === "service";
  const trackStock = !isService && data.track_stock;
  const variants: { id?: string; attributes: Record<string, string>; sku: string | null; price_cents: number | null; stock: number }[] = [];
  if (!isService) for (const variant of data.variants) {
    const variantAttributes = cleanVariantAttributes(niche, variant.attributes);
    if (!variantAttributes) return { error: "Cada variação precisa de uma opção da lista (tamanho, cor...)." };
    const price = variant.price ? parseMoneyCents(variant.price) : null;
    if (price !== null && (!Number.isSafeInteger(price) || price <= data.entry_cents)) return { error: "Preço da variação precisa ser maior que a entrada." };
    variants.push({ id: variant.id, attributes: variantAttributes, sku: optional(variant.sku), price_cents: price, stock: variant.stock });
  }
  const keys = variants.map((variant) => JSON.stringify(Object.entries(variant.attributes).sort()));
  if (new Set(keys).size !== keys.length) return { error: "Há variações repetidas. Deixe só uma de cada." };

  const values = {
    kind: data.kind, niche, category: optional(data.category), name: data.name, brand: optional(data.brand), sku: optional(data.sku),
    barcode: optional(data.barcode), unit: data.unit, description: optional(data.description), price_cents: data.price_cents,
    cost_cents: data.cost_cents, entry_cents: data.entry_cents, installment_count: data.installment_count,
    payment_frequency: data.payment_frequency, attributes, track_stock: trackStock,
    imei_tracked: store.segment === "celulares" && !isService && data.imei_tracked, min_stock: trackStock ? data.min_stock : 0,
    photo_paths: data.photos,
  };
  const idValue = z.uuid().safeParse(field(formData, "id"));
  const isNew = !idValue.success;
  // Product, variants and deactivations are saved in one transaction (variants not listed are deactivated;
  // sales and movements keep pointing to them).
  const { data: saved, error: saveError } = await context.client.rpc("save_store_product", {
    p_product_id: idValue.success ? idValue.data : null as unknown as string,
    p_values: values as never,
    p_variants: variants.map((variant) => ({ id: variant.id ?? null, attributes: variant.attributes, sku: variant.sku, price_cents: variant.price_cents })) as never,
  });
  if (saveError || !saved) {
    if (saveError?.code === "P0D04") return { error: "A Matriz define o preço e a entrada deste item. Atualize a ficha antes de salvar." };
    if (saveError?.code === "55000" && saveError.message.includes("stock to zero")) return { error: "Antes de ativar IMEI, zere o estoque sem identificação deste produto e de suas variações. Depois, cadastre cada aparelho pelo IMEI." };
    if (saveError?.code === "55000") return { error: "Não é possível desativar o controle de IMEI depois de cadastrar aparelhos ou propostas vinculadas." };
    if (saveError?.code === "23505") return { error: "Este SKU já está em outro produto da loja." };
    if (saveError?.code === "22023" && /variant/.test(saveError.message)) return { error: "Uma variação não pertence a este produto. Recarregue a página." };
    return { error: "Não foi possível salvar. Confira os dados e tente de novo." };
  }
  const result = saved as { id: string; created_variants: { index: number; id: string }[] };
  const productId = result.id;
  if (!isNew && !await releasePricedProduct(context.client, productId, storeId)) return { error: "O preço foi salvo, mas o produto continua inativo. Reative na lista de produtos." };
  const stockQueue: { variantId: string | null; qty: number }[] = [];
  for (const created of result.created_variants) {
    const variant = variants[created.index];
    if (variant && variant.stock > 0) stockQueue.push({ variantId: created.id, qty: variant.stock });
  }
  // Initial stock goes in as an 'entrada' movement (stock is never written directly).
  if (isNew && !variants.length && data.initial_stock > 0) stockQueue.push({ variantId: null, qty: data.initial_stock });
  if (trackStock) for (const item of stockQueue) {
    const { error } = await context.client.rpc("adjust_stock", { p_product_id: productId, p_variant_id: item.variantId, p_delta: item.qty, p_reason: "entrada", p_note: "Estoque inicial" });
    if (error) { revalidatePath("/loja/produtos"); redirect(`/loja/produtos/${productId}?aviso=estoque`); }
  }
  revalidatePath("/loja/produtos");
  revalidatePath("/loja/produtos/estoque");
  redirect(`/loja/produtos?salvo=1`);
}

/** Records a manual stock movement after checking the active unit and the staff capability. */
async function recordStockMovement(formData: FormData): Promise<string | null> {
  const context = await getAccessContext();
  if (!context?.membership?.active || !context.membership.store_id || !storeCan(context.membership, "estoque_movimentar")) redirect("/acesso-negado");
  // "item" is "<product id>" or "<product id>:<variant id>" (one select lists products and their variants).
  const [productRaw = "", variantRaw = ""] = field(formData, "item").split(":");
  const productId = z.uuid().safeParse(productRaw);
  const variantId = variantRaw ? z.uuid().safeParse(variantRaw) : null;
  const reason = field(formData, "reason");
  const quantity = Number(field(formData, "quantity"));
  if (!productId.success || (variantId && !variantId.success) || !["entrada", "ajuste_mais", "ajuste_menos", "perda", "devolucao"].includes(reason)
    || !Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) return "dados";
  const delta = reason === "perda" || reason === "ajuste_menos" ? -quantity : quantity;
  const { error, status } = await context.client.rpc("adjust_stock", {
    p_product_id: productId.data, p_variant_id: variantId?.success ? variantId.data : null, p_delta: delta,
    p_reason: reason.startsWith("ajuste") ? "ajuste" : reason, p_note: field(formData, "note").slice(0, 280),
  });
  if (error) {
    if (!error.code || status === 502 || status === 503 || status === 504) return "conexao";
    if (error.code === "42501") return "permissao";
    if (error.code === "55000" && /IMEI/.test(error.message)) return "imei";
    if (/variant required/.test(error.message)) return "variacao";
    return /not tracked/.test(error.message) ? "sem-controle" : "1";
  }
  revalidatePath("/loja/produtos");
  revalidatePath("/loja/produtos/estoque");
  return null;
}

export async function adjustStock(formData: FormData) {
  const back = field(formData, "back") === "lista" ? "/loja/produtos" : "/loja/produtos/estoque";
  const code = await recordStockMovement(formData);
  redirect(code ? `${back}?erro=${code === "conexao" ? "1" : code}` : `${back}?movimentado=1`);
}

export type StockFormState = { error?: string; values?: { item: string; reason: string; quantity: string; note: string } };

export async function adjustStockFromForm(_previous: StockFormState, formData: FormData): Promise<StockFormState> {
  let error: string | null;
  try {
    error = await recordStockMovement(formData);
  } catch (cause) {
    unstable_rethrow(cause);
    error = "conexao";
  }
  if (error) {
    const raw = (key: string, max: number) => {
      const value = formData.get(key);
      return typeof value === "string" ? value.slice(0, max) : "";
    };
    return { error, values: { item: raw("item", 73), reason: raw("reason", 20), quantity: raw("quantity", 12), note: raw("note", 280) } };
  }
  const filters = new URLSearchParams({ movimentado: "1" });
  const product = z.uuid().safeParse(field(formData, "filtro_produto"));
  const reason = field(formData, "filtro_motivo");
  if (product.success) filters.set("produto", product.data);
  if (["entrada", "venda", "cancelamento", "ajuste", "perda", "devolucao"].includes(reason)) filters.set("motivo", reason);
  redirect(`/loja/produtos/estoque?${filters}`);
}

/** Items loaded without a price wait at one cent, inactive, in this category; the first real price puts them on sale. */
async function releasePricedProduct(client: SupabaseClient, id: string, storeId: string) {
  const { error } = await client.from("store_products").update({ category: null, active: true })
    .eq("id", id).eq("store_id", storeId).eq("category", "Falta preço").gt("price_cents", 1);
  return !error;
}

/** Quick price change from the catalog card (store admin only, own store; RLS and the entry < price check also apply). */
export async function updateProductPrice(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !context.membership.store_id || !storeCan(context.membership, "produtos_editar")) redirect("/loja/produtos?permissao=1");
  const back = /^\/loja\/produtos(\?[\w%=&.,+*-]*)?$/.test(field(formData, "back")) ? field(formData, "back") : "/loja/produtos";
  const join = back.includes("?") ? "&" : "?";
  const id = z.uuid().safeParse(field(formData, "id"));
  const cents = parseMoneyCents(field(formData, "price"));
  if (!id.success || !Number.isSafeInteger(cents) || cents <= 0 || cents > 99_999_999_999) redirect(`${back}${join}erro=preco`);
  const { data: product } = await context.client.from("store_products").select("entry_cents").eq("id", id.data).eq("store_id", context.membership.store_id).maybeSingle();
  if (!product) redirect(`${back}${join}erro=1`);
  if (cents <= Number(product.entry_cents)) redirect(`${back}${join}erro=preco-entrada`);
  const { data, error } = await context.client.from("store_products").update({ price_cents: cents, updated_at: new Date().toISOString() })
    .eq("id", id.data).eq("store_id", context.membership.store_id).select("id").maybeSingle();
  if (error?.code === "P0D04") redirect(`${back}${join}erro=preco-matriz`);
  if (error || !data || !await releasePricedProduct(context.client, id.data, context.membership.store_id)) redirect(`${back}${join}erro=1`);
  revalidatePath("/loja/produtos");
  redirect(`${back}${join}salvo=preco`);
}
