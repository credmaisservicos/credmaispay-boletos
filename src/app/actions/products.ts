"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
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
  initial_stock: z.number("Confira o estoque inicial.").int("Confira o estoque inicial.").min(0, "Estoque inicial não pode ser negativo.").max(100_000),
  min_stock: z.number("Confira o estoque mínimo.").int("Confira o estoque mínimo.").min(0).max(1_000_000),
  photos: z.array(z.string()).max(6, "Até 6 fotos."),
  variants: z.array(variantSchema).max(60, "Até 60 variações."),
}).refine((value) => value.entry_cents < value.price_cents, "A entrada precisa ser menor que o preço.");

/** Creates or updates a product or service with its niche attributes, variants, photos and initial stock. */
export async function saveCatalogProduct(_previous: ProductFormState, formData: FormData): Promise<ProductFormState> {
  const context = await getAccessContext();
  if (!context?.membership?.active || !context.membership.store_id || context.membership.role !== "store_admin") {
    return { error: "Somente o responsável da loja cadastra produtos." };
  }
  const storeId = context.membership.store_id;
  const money = (key: string) => { const value = field(formData, key); return value ? parseMoneyCents(value) : null; };
  const nicheValue = field(formData, "niche") || null;
  const parsed = productSchema.safeParse({
    kind: field(formData, "kind"), niche: nicheValue, category: field(formData, "category"), name: field(formData, "name"),
    brand: field(formData, "brand"), sku: field(formData, "sku"), barcode: field(formData, "barcode"), unit: field(formData, "unit"),
    description: field(formData, "description"), price_cents: money("price") ?? Number.NaN, cost_cents: money("cost"),
    entry_cents: money("entry") ?? 0, installment_count: Number(field(formData, "installment_count")),
    payment_frequency: field(formData, "payment_frequency"), track_stock: field(formData, "track_stock") === "yes",
    initial_stock: Number(field(formData, "initial_stock") || "0"), min_stock: Number(field(formData, "min_stock") || "0"),
    photos: json(formData, "photos") ?? [], variants: json(formData, "variants") ?? [],
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira os dados." };
  const data = parsed.data;
  const niche = isNicheKey(data.niche) ? data.niche : null;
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
    payment_frequency: data.payment_frequency, attributes, track_stock: trackStock, min_stock: trackStock ? data.min_stock : 0,
    photo_paths: data.photos, updated_at: new Date().toISOString(),
  };
  const idValue = z.uuid().safeParse(field(formData, "id"));
  const isNew = !idValue.success;
  const saved = idValue.success
    ? await context.client.from("store_products").update(values).eq("id", idValue.data).eq("store_id", storeId).select("id").maybeSingle()
    : await context.client.from("store_products").insert({ ...values, store_id: storeId, created_by: context.user.id }).select("id").single();
  if (saved.error || !saved.data) return { error: saved.error?.code === "23505" ? "Este SKU já está em outro produto da loja." : "Não foi possível salvar. Confira os dados e tente de novo." };
  const productId = saved.data.id as string;

  // Variants: known ids are updated, new rows inserted, rows removed from the list are deactivated
  // (sales and movements keep pointing to them).
  const { data: existing } = await context.client.from("product_variants").select("id").eq("product_id", productId);
  const existingIds = new Set((existing ?? []).map((row) => row.id as string));
  if (variants.some((variant) => variant.id && !existingIds.has(variant.id))) return { error: "Uma variação não pertence a este produto. Recarregue a página." };
  const keep = new Set(variants.flatMap((variant) => variant.id ? [variant.id] : []));
  const removed = [...existingIds].filter((id) => !keep.has(id));
  if (removed.length) {
    const { error } = await context.client.from("product_variants").update({ active: false }).in("id", removed).eq("product_id", productId);
    if (error) return { error: "Não foi possível atualizar as variações." };
  }
  const stockQueue: { variantId: string | null; qty: number }[] = [];
  for (const variant of variants) {
    const row = { attributes: variant.attributes, sku: variant.sku, price_cents: variant.price_cents, active: true };
    if (variant.id) {
      const { error } = await context.client.from("product_variants").update(row).eq("id", variant.id).eq("product_id", productId);
      if (error) return { error: "Não foi possível atualizar as variações." };
    } else {
      const { data: created, error } = await context.client.from("product_variants").insert({ ...row, store_id: storeId, product_id: productId }).select("id").single();
      if (error || !created) return { error: "Não foi possível salvar as variações." };
      if (variant.stock > 0) stockQueue.push({ variantId: created.id as string, qty: variant.stock });
    }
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

/** Stock entry, adjustment, loss or return (store admin or staff who sells). */
export async function adjustStock(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !context.membership.store_id || !storeCan(context.membership, "vender") || !storeCan(context.membership, "produtos")) redirect("/acesso-negado");
  // "item" is "<product id>" or "<product id>:<variant id>" (one select lists products and their variants).
  const [productRaw = "", variantRaw = ""] = field(formData, "item").split(":");
  const productId = z.uuid().safeParse(productRaw);
  const variantId = variantRaw ? z.uuid().safeParse(variantRaw) : null;
  const reason = field(formData, "reason");
  const quantity = Number(field(formData, "quantity"));
  const back = field(formData, "back") === "lista" ? "/loja/produtos" : "/loja/produtos/estoque";
  if (!productId.success || (variantId && !variantId.success) || !["entrada", "ajuste_mais", "ajuste_menos", "perda", "devolucao"].includes(reason)
    || !Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) redirect(`${back}?erro=dados`);
  const delta = reason === "perda" || reason === "ajuste_menos" ? -quantity : quantity;
  const { error } = await context.client.rpc("adjust_stock", {
    p_product_id: productId.data, p_variant_id: variantId?.success ? variantId.data : null, p_delta: delta,
    p_reason: reason.startsWith("ajuste") ? "ajuste" : reason, p_note: field(formData, "note").slice(0, 280),
  });
  if (error) {
    const code = error.code === "42501" ? "permissao" : /variant required/.test(error.message) ? "variacao" : /not tracked/.test(error.message) ? "sem-controle" : "1";
    redirect(`${back}?erro=${code}`);
  }
  revalidatePath("/loja/produtos");
  revalidatePath("/loja/produtos/estoque");
  redirect(`${back}?movimentado=1`);
}

/** Quick price change from the catalog card (store admin only, own store; RLS and the entry < price check also apply). */
export async function updateProductPrice(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !context.membership.store_id || context.membership.role !== "store_admin") redirect("/loja/produtos?permissao=1");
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
  if (error || !data) redirect(`${back}${join}erro=1`);
  revalidatePath("/loja/produtos");
  redirect(`${back}${join}salvo=preco`);
}
