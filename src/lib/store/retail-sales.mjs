const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const textKey = value => String(value ?? "").normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
const codeKey = value => String(value ?? "").replace(/[^a-z0-9]/gi, "").toLocaleLowerCase("en-US");
const retailMethods = new Set(["cash", "pix", "debit_card", "credit_card"]);
const validDay = value => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return "";
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
};

export function normalizeRetailSalesFilters(params = {}) {
  const first = value => Array.isArray(value) ? value[0] : value;
  const rawValue = first(params.q);
  const raw = typeof rawValue === "string" ? rawValue.trim().slice(0, 80) : "";
  const q = raw.replace(/[%_]/g, " ").replace(/\s+/g, " ").trim();
  const digits = raw.replace(/\D/g, "");
  const phone = raw && !/[a-z]/i.test(raw) ? digits : "";
  const rawMethod = first(params.metodo);
  const method = typeof rawMethod === "string" && retailMethods.has(rawMethod) ? rawMethod : "";
  const rawFrom = first(params.de);
  const rawUntil = first(params.ate);
  const from = validDay(rawFrom);
  const until = validDay(rawUntil);
  const invalidDate = (rawFrom && !from) || (rawUntil && !until);
  return { q, phone, method, from, until, invalidRange: Boolean(invalidDate || (from && until && from > until)) };
}

export function findRetailCatalogMatches(products, query, maxMatches = 8) {
  if (!Array.isArray(products)) return [];
  const text = textKey(query);
  const code = codeKey(query);
  if (!text || !code) return [];

  const unique = matches => [...new Map(matches.map(match => [`${match.productId}:${match.variantId ?? ""}`, match])).values()];
  const exactVariants = [];
  const exactProducts = [];
  for (const product of products) {
    for (const variant of product.variants ?? []) {
      if (codeKey(variant.sku) === code) exactVariants.push({ productId: product.id, variantId: variant.id, exactCode: true });
    }
    if (codeKey(product.barcode) === code || codeKey(product.sku) === code) {
      exactProducts.push({ productId: product.id, variantId: null, exactCode: true });
    }
  }
  if (exactVariants.length) return unique(exactVariants);
  if (exactProducts.length) return unique(exactProducts);

  const matches = [];
  for (const product of products) {
    const productName = textKey(product.name);
    if (productName.includes(text) || (code.length >= 2 && [product.sku, product.barcode].some(value => codeKey(value).includes(code)))) {
      matches.push({ productId: product.id, variantId: null, exactCode: false });
      continue;
    }
    for (const variant of product.variants ?? []) {
      const attributes = Object.entries(variant.attributes ?? {}).flat().map(textKey).join(" ");
      if ((code.length >= 2 && codeKey(variant.sku).includes(code)) || attributes.includes(text)) {
        matches.push({ productId: product.id, variantId: variant.id, exactCode: false });
      }
    }
  }
  return unique(matches).slice(0, maxMatches);
}

export function mergeRetailSaleRows(rows) {
  const items = [];
  const positions = new Map();
  for (const row of rows) {
    if (!row?.productId) continue;
    const variantId = row.variantId || null;
    const key = `${row.productId}:${variantId ?? ""}`.toLowerCase();
    const position = positions.get(key);
    if (position === undefined) {
      positions.set(key, items.length);
      items.push({ productId: row.productId, variantId, quantity: Number(row.quantity) });
    } else {
      items[position].quantity += Number(row.quantity);
    }
  }
  return items;
}

export function retailReceiptMatchesTotal(totalCents, items) {
  const total = Number(totalCents);
  if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(items) || items.length === 0) return false;
  let sum = 0;
  for (const item of items) {
    const quantity = Number(item?.quantity);
    const unit = Number(item?.unit_price_cents);
    const line = Number(item?.total_cents);
    if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(unit) || unit < 1
      || !Number.isSafeInteger(line) || line !== quantity * unit) return false;
    sum += line;
    if (!Number.isSafeInteger(sum)) return false;
  }
  return sum === total;
}

export function parseRetailSaleItems(raw) {
  let rows;
  try { rows = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 30) return null;

  const seen = new Set();
  const items = [];
  for (const row of rows) {
    if (!row || typeof row !== "object" || !uuid.test(row.product_id) || (row.variant_id != null && !uuid.test(row.variant_id))
      || !Number.isSafeInteger(row.quantity) || row.quantity < 1 || row.quantity > 100_000) return null;
    const key = `${row.product_id}:${row.variant_id ?? ""}`.toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    items.push({ productId: row.product_id, variantId: row.variant_id ?? null, quantity: row.quantity });
  }
  return items;
}
