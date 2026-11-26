// Products and inventory: niche attributes, variants, stock movements, sale and cancellation, store isolation,
// operator read and the store pages. QA data only (cleanup.sql).
import { randomUUID, randomBytes } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
const day = (o = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + o * 86400000));
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h = { Prefer: "return=representation" }) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a ?? {} });
const select = (s, p) => call("GET", `/rest/v1/${p}`, { token: s.access_token });
const post = (s, table, body) => call("POST", `/rest/v1/${table}`, { token: s.access_token, body, headers: { Prefer: "return=representation" } });
const patch = (s, path, body) => call("PATCH", `/rest/v1/${path}`, { token: s.access_token, body, headers: { Prefer: "return=representation" } });
async function makeUser(label, membership) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  if (membership) await service("POST", "/rest/v1/user_memberships", { user_id: c.data.id, active: true, ...membership }, { Prefer: "return=minimal" });
  const { data: session } = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: ["operator", "store_admin"].includes(membership?.role) ? await enrollQaMfa(call, session) : session };
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const page = async (path, s) => { const r = await fetch(`${STORE_HOST}${path}`, { headers: { cookie: cookie(s) }, redirect: "manual" }); return { status: r.status, text: (await r.text()).replace(/<!-- -->/g, "") }; };
const cpf = () => { const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)); for (const n of [9, 10]) { const s = d.reduce((a, x, i) => a + x * (n + 1 - i), 0); d.push((s * 10) % 11 % 10); } return d.join(""); };
const stockOf = async (table, id) => (await service("GET", `/rest/v1/${table}?id=eq.${id}&select=stock_qty`)).data?.[0]?.stock_qty;

console.log("\n## Produtos e estoque");
try {
  const admin = await makeUser("est-admin", { role: "operator", operator_role: "admin" });
  const A = admin.session;
  const slug = `loja-teste-qa-est-${tag}`;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA Estoque ${tag}`, p_slug: slug })).data;
  const otherId = (await rpc(A, "create_store", { p_name: `Loja Teste QA Estoque 2 ${tag}`, p_slug: `loja-teste-qa-est2-${tag}` })).data;
  const owner = await makeUser("est-dono"), seller = await makeUser("est-vend"), cashier = await makeUser("est-caixa"), other = await makeUser("est-outra");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: seller.id, p_store_id: storeId, p_role: "store_staff" });
  await rpc(A, "assign_store_membership", { p_user_id: cashier.id, p_store_id: storeId, p_role: "store_staff" });
  await rpc(A, "assign_store_membership", { p_user_id: other.id, p_store_id: otherId, p_role: "store_admin" });
  other.session = await enrollQaMfa(call, other.session);
  await service("PATCH", `/rest/v1/user_memberships?user_id=eq.${seller.id}`, { staff_profile: "vendedor" }, { Prefer: "return=minimal" });
  await service("PATCH", `/rest/v1/user_memberships?user_id=eq.${cashier.id}`, { staff_profile: "caixa" }, { Prefer: "return=minimal" });
  const S = owner.session;

  // Product with niche attributes and variants, as the server action writes it.
  const shoe = await post(S, "store_products", { store_id: storeId, created_by: owner.id, name: `Tênis QA ${tag}`, kind: "product", niche: "calcados", category: "Tênis", brand: "Olympikus", sku: `QA-${tag}`, unit: "par",
    price_cents: 29990, entry_cents: 0, installment_count: 5, attributes: { genero: "Unissex", material: "Tecido" }, track_stock: true, min_stock: 2 });
  const shoeId = shoe.data?.[0]?.id;
  check("responsável cadastra produto com nicho e características", shoe.ok && shoeId && shoe.data[0].attributes?.genero === "Unissex", JSON.stringify(shoe.data));
  check("nicho fora da lista é recusado", !(await post(S, "store_products", { store_id: storeId, created_by: owner.id, name: "X QA", price_cents: 100, niche: "padaria" })).ok);
  check("serviço com controle de estoque é recusado", !(await post(S, "store_products", { store_id: storeId, created_by: owner.id, name: "Serviço QA", price_cents: 100, kind: "service", track_stock: true })).ok);
  check("foto fora da pasta da loja é recusada", !(await post(S, "store_products", { store_id: storeId, created_by: owner.id, name: "Foto QA", price_cents: 100, track_stock: false, photo_paths: [`${otherId}/${randomUUID()}/${randomUUID()}.jpg`] })).ok);
  check("foto na pasta da loja é aceita", (await post(S, "store_products", { store_id: storeId, created_by: owner.id, name: `Foto QA ${tag}`, price_cents: 100, track_stock: false, photo_paths: [`${storeId}/${randomUUID()}/${randomUUID()}.jpg`] })).ok);
  check("estoque não é gravado direto no cadastro", !(await post(S, "store_products", { store_id: storeId, created_by: owner.id, name: "Estoque QA", price_cents: 100, stock_qty: 50 })).ok);
  const v38 = (await post(S, "product_variants", { store_id: storeId, product_id: shoeId, attributes: { tamanho: "38", cor: "Preto" } })).data?.[0];
  const v40 = (await post(S, "product_variants", { store_id: storeId, product_id: shoeId, attributes: { tamanho: "40", cor: "Preto" }, price_cents: 31990 })).data?.[0];
  check("responsável cadastra variações", v38?.id && v40?.id);
  check("funcionário não cadastra produto", !(await post(seller.session, "store_products", { store_id: storeId, created_by: seller.id, name: "Vend QA", price_cents: 100 })).ok);
  check("funcionário não cadastra variação", !(await post(seller.session, "product_variants", { store_id: storeId, product_id: shoeId, attributes: { tamanho: "41" } })).ok);
  check("estoque não muda por atualização direta", ((await patch(S, `store_products?id=eq.${shoeId}`, { stock_qty: 99 })).ok === false) && ((await patch(S, `product_variants?id=eq.${v38.id}`, { stock_qty: 99 })).ok === false));

  // Movements.
  const adjust = (s, productId, variantId, delta, reason, note = null) => rpc(s, "adjust_stock", { p_product_id: productId, p_variant_id: variantId, p_delta: delta, p_reason: reason, p_note: note });
  check("entrada na variação", (await adjust(S, shoeId, v38.id, 5, "entrada", "NF QA")).data === 5);
  await adjust(S, shoeId, v40.id, 2, "entrada");
  check("produto com variações exige a variação", !(await adjust(S, shoeId, null, 1, "entrada")).ok);
  check("caixa (sem vendas) não movimenta estoque", !(await adjust(cashier.session, shoeId, v38.id, 1, "entrada")).ok);
  check("vendedor lança perda", (await adjust(seller.session, shoeId, v38.id, -1, "perda", "Avaria QA")).data === 4);
  check("perda com quantidade positiva é recusada", !(await adjust(S, shoeId, v38.id, 1, "perda")).ok);
  check("motivo 'venda' manual é recusado", !(await adjust(S, shoeId, v38.id, -1, "venda")).ok);
  const plain = (await post(S, "store_products", { store_id: storeId, created_by: owner.id, name: `Micro-ondas QA ${tag}`, niche: "eletro", category: "Micro-ondas", price_cents: 54900, attributes: { voltagem: "220V" }, track_stock: true })).data?.[0];
  await adjust(S, plain.id, null, 5, "entrada");
  check("entrada e perda no produto sem variação", (await adjust(S, plain.id, null, -2, "perda")).data === 3 && await stockOf("store_products", plain.id) === 3);
  const off = (await post(S, "store_products", { store_id: storeId, created_by: owner.id, name: `Sem controle QA ${tag}`, price_cents: 1000, track_stock: false })).data?.[0];
  check("produto sem controle de estoque não movimenta", !(await adjust(S, off.id, null, 1, "entrada")).ok);
  const moves = (await select(S, `stock_movements?product_id=eq.${shoeId}&select=delta,reason,created_by`)).data ?? [];
  check("movimentações ficam registradas com o autor", moves.length === 3 && moves.some((m) => m.reason === "perda" && m.created_by === seller.id), JSON.stringify(moves));
  check("loja não grava movimentação direto", !(await post(S, "stock_movements", { store_id: storeId, product_id: shoeId, delta: 10, reason: "entrada" })).ok);

  // Isolation and operator read.
  check("outra loja não vê o produto nem as variações", ((await select(other.session, `store_products?id=eq.${shoeId}&select=id`)).data ?? []).length === 0
    && ((await select(other.session, `product_variants?product_id=eq.${shoeId}&select=id`)).data ?? []).length === 0);
  check("outra loja não vê as movimentações", ((await select(other.session, `stock_movements?store_id=eq.${storeId}&select=id`)).data ?? []).length === 0);
  check("outra loja não movimenta o estoque", !(await adjust(other.session, shoeId, v38.id, 10, "entrada")).ok && await stockOf("product_variants", v38.id) === 4);
  check("outra loja não altera o produto", ((await patch(other.session, `store_products?id=eq.${shoeId}`, { name: "Invadido QA" })).data ?? []).length === 0);
  check("operador lê produtos e movimentações", ((await select(A, `stock_movements?store_id=eq.${storeId}&select=id`)).data ?? []).length >= 5
    && ((await select(A, `product_variants?product_id=eq.${shoeId}&select=id`)).data ?? []).length === 2);

  // Application with the product (as the app saves it) and a sale.
  const customerCpf = cpf();
  const customer = (await post(S, "customers", { store_id: storeId, created_by: owner.id, full_name: `Cliente QA Estoque ${tag}`, cpf: customerCpf, birth_date: "1990-05-05", phone: "11999990000", email: `c-est-${tag}@teste.invalid` })).data?.[0];
  const draftValues = { store_id: storeId, created_by: owner.id, customer_id: customer.id, request_key: randomUUID(), proposed_sale_amount_cents: 31990, proposed_entry_cents: 0, proposed_installment_count: 4, proposed_installment_cents: 7998, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() };
  const draft = await post(S, "applications", { ...draftValues, product_id: shoeId, variant_id: v40.id });
  check("solicitação guarda o produto e a variação", draft.ok && draft.data?.[0]?.variant_id === v40.id, JSON.stringify(draft.data));
  check("solicitação recusa variação de outro produto", !(await post(S, "applications", { ...draftValues, request_key: randomUUID(), product_id: plain.id, variant_id: v40.id })).ok);
  const otherProduct = (await post(other.session, "store_products", { store_id: otherId, created_by: other.id, name: `Outro QA ${tag}`, price_cents: 1000 })).data?.[0];
  check("solicitação recusa produto de outra loja", !(await post(S, "applications", { ...draftValues, request_key: randomUUID(), product_id: otherProduct.id })).ok);
  check("loja troca o produto do rascunho", (await patch(S, `applications?id=eq.${draft.data[0].id}`, { product_id: shoeId, variant_id: v38.id })).data?.[0]?.variant_id === v38.id);

  const app = (await service("POST", "/rest/v1/applications", { ...draftValues, request_key: randomUUID(), status: "submitted", submitted_at: new Date().toISOString(), product_id: shoeId, variant_id: v40.id })).data?.[0];
  await rpc(A, "start_application_review", { p_application_id: app.id });
  await rpc(A, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 31990, p_approved_entry_cents: 0, p_approved_installment_count: 4, p_approved_addon_rate_bps: 0, p_valid_until: day(7) });
  const sale = (await service("POST", "/rest/v1/sales", { store_id: storeId, application_id: app.id, created_by: owner.id, sale_amount_cents: 31990, entry_cents: 0, installment_count: 4, installment_cents: 7998, total_installments_cents: 31992, pricing_version: 0, status: "active" })).data?.[0];
  check("venda é registrada", Boolean(sale?.id), JSON.stringify(sale));
  check("venda tira uma unidade da variação", await stockOf("product_variants", v40.id) === 1);
  check("venda gera movimentação 'venda'", ((await select(S, `stock_movements?sale_id=eq.${sale.id}&reason=eq.venda&select=delta`)).data ?? [])[0]?.delta === -1);
  const reservation = await rpc(A, "reserve_sale_cancellation", { p_sale_id: sale.id });
  check("operador financeiro reserva cancelamento da venda", reservation.ok, JSON.stringify(reservation.data));
  const cancelled = reservation.ok ? await rpc(A, "cancel_sale", { p_sale_id: sale.id, p_reason: "Cancelamento QA da venda" }) : reservation;
  check("venda cancelada pelo fluxo autorizado", cancelled.ok, JSON.stringify(cancelled.data));
  check("venda cancelada devolve a unidade", await stockOf("product_variants", v40.id) === 2);
  check("cancelamento registrado uma vez", ((await select(S, `stock_movements?sale_id=eq.${sale.id}&reason=eq.cancelamento&select=delta`)).data ?? []).length === 1);

  // Pages.
  const list = await page("/loja/produtos", S);
  check("página /loja/produtos", list.status === 200 && list.text.includes(`Tênis QA ${tag}`) && list.text.includes("Novo produto ou serviço") && list.text.includes("Movimentar estoque"), String(list.status));
  const form = await page("/loja/produtos/novo", S);
  check("página /loja/produtos/novo", form.status === 200 && form.text.includes("Novo produto ou serviço") && form.text.includes("Tirar foto") && form.text.includes("Escolher fotos"), String(form.status));
  const edit = await page(`/loja/produtos/${shoeId}`, S);
  check("página de edição mostra as variações", edit.status === 200 && edit.text.includes("Variações") && edit.text.includes("Numeração"), String(edit.status));
  const stock = await page("/loja/produtos/estoque", S);
  check("página /loja/produtos/estoque", stock.status === 200 && stock.text.includes("Entrada / ajuste / perda") && stock.text.includes("Avaria QA"), String(stock.status));
  check("funcionário não abre o cadastro", (await page("/loja/produtos/novo", seller.session)).status !== 200 || !(await page("/loja/produtos/novo", seller.session)).text.includes("Tirar foto"));
  const sell = await page(`/loja/solicitacoes/nova?produto=${shoeId}&variacao=${v40.id}`, S);
  check("Vender este preenche produto e variação", sell.status === 200 && /value="Tênis QA [^"]*(40 · Preto|Preto · 40)"/.test(sell.text), `${sell.status} ${(sell.text.match(/id="sale_description"[^>]*>/) ?? [sell.text.slice(0, 300)])[0]}`);
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
