// Street team: coordinator and seller, form sent by the seller to a partner store, attribution of the
// application and sale, commissions, team visibility, late customers and the panels. QA data only (cleanup.sql).
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const ADMIN_HOST = `https://${process.env.ADMIN_HOST}`, STORE_HOST = `https://${process.env.STORE_HOST}`;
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
async function makeUser(label, membership) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  if (membership) await service("POST", "/rest/v1/user_memberships", { user_id: c.data.id, active: true, ...membership }, { Prefer: "return=minimal" });
  const { data: session } = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: ["operator", "store_admin"].includes(membership?.role) ? await enrollQaMfa(call, session) : session };
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const page = async (host, path, s) => (await (await fetch(`${host}${path}`, { headers: { cookie: cookie(s) } })).text()).replace(/<!-- -->/g, "");
const cpf = () => { const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)); for (const n of [9, 10]) { const s = d.reduce((a, x, i) => a + x * (n + 1 - i), 0); d.push((s * 10) % 11 % 10); } return d.join(""); };
const phone = () => `119${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const hash = () => createHash("sha256").update(randomBytes(32)).digest("hex");

console.log("\n## Equipe de rua");
try {
  const admin = await makeUser("rua-admin", { role: "operator", operator_role: "admin" });
  const analyst = await makeUser("rua-an", { role: "operator", operator_role: "analyst" });
  const fin = await makeUser("rua-fin", { role: "operator", operator_role: "finance" });
  const A = admin.session;
  const slug = `loja-teste-qa-rua-${tag}`;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA Rua ${tag}`, p_slug: slug })).data;
  const st = await makeUser("rua-loja");
  await rpc(A, "assign_store_membership", { p_user_id: st.id, p_store_id: storeId, p_role: "store_admin" });
  st.session = await enrollQaMfa(call, st.session);
  const coord = await makeUser("rua-coord"), seller = await makeUser("rua-vend"), coord2 = await makeUser("rua-coord2"), seller2 = await makeUser("rua-vend2");
  const agent = (s, args) => rpc(s, "set_field_agent", { p_phone: null, p_override_bps: 0, p_active: true, p_coordinator_id: null, ...args });

  check("analista não cadastra equipe de rua", !(await agent(analyst.session, { p_user_id: coord.id, p_kind: "coordinator", p_full_name: "Coord QA", p_rate_bps: 200 })).ok);
  check("admin cadastra coordenador", (await agent(A, { p_user_id: coord.id, p_kind: "coordinator", p_full_name: `Coord QA ${tag}`, p_rate_bps: 200, p_override_bps: 100 })).ok);
  check("admin cadastra vendedor na equipe", (await agent(A, { p_user_id: seller.id, p_kind: "seller", p_coordinator_id: coord.id, p_full_name: `Vendedor QA ${tag}`, p_rate_bps: 300 })).ok);
  await agent(A, { p_user_id: coord2.id, p_kind: "coordinator", p_full_name: `Coord2 QA ${tag}`, p_rate_bps: 200 });
  await agent(A, { p_user_id: seller2.id, p_kind: "seller", p_coordinator_id: coord2.id, p_full_name: `Vendedor2 QA ${tag}`, p_rate_bps: 300 });
  check("usuário de loja não vira equipe de rua", !(await agent(A, { p_user_id: st.id, p_kind: "coordinator", p_full_name: "Loja QA", p_rate_bps: 0 })).ok);
  check("vendedor sem coordenador é recusado", !(await agent(A, { p_user_id: randomUUID(), p_kind: "seller", p_full_name: "Sem QA", p_rate_bps: 0 })).ok);

  const stores = (await rpc(seller.session, "field_store_list")).data;
  check("vendedor vê as lojas parceiras", Array.isArray(stores) && stores.some((s) => s.slug === slug));
  check("loja não usa a lista da equipe de rua", !(await rpc(st.session, "field_store_list")).ok);

  const name = `Cliente QA Rua ${tag}`, customerCpf = cpf(), customerPhone = phone();
  const formData = { consent: true, full_name: name, cpf: customerCpf, phone: customerPhone, birth_date: "1990-05-05", email: "", amount_cents: "100000" };
  const sent = await rpc(seller.session, "submit_field_pre_application", { p_slug: slug, p_data: formData, p_token_hash: hash() });
  check("vendedor envia ficha para a loja", sent.ok && sent.data?.id, JSON.stringify(sent.data));
  check("loja não envia ficha como equipe de rua", !(await rpc(st.session, "submit_field_pre_application", { p_slug: slug, p_data: formData, p_token_hash: hash() })).ok);
  check("ficha sem autorização é recusada", !(await rpc(seller.session, "submit_field_pre_application", { p_slug: slug, p_data: { ...formData, consent: false }, p_token_hash: hash() })).ok);
  const pre = (await service("GET", `/rest/v1/pre_applications?id=eq.${sent.data?.id}&select=field_agent_id,source,store_id`)).data?.[0];
  check("ficha fica marcada com o vendedor", pre?.field_agent_id === seller.id && pre?.source === "equipe_rua" && pre?.store_id === storeId);
  check("loja vê a ficha do vendedor", ((await select(st.session, `pre_applications?id=eq.${sent.data?.id}&select=id`)).data ?? []).length === 1);

  // The store opens the application for the same CPF: credited to the seller.
  const customer = (await service("POST", "/rest/v1/customers", { store_id: storeId, created_by: st.id, full_name: name, cpf: customerCpf, birth_date: "1990-05-05", phone: customerPhone, email: `c-rua-${tag}@teste.invalid` })).data[0];
  const app = (await service("POST", "/rest/v1/applications", { store_id: storeId, created_by: st.id, customer_id: customer.id, request_key: randomUUID(), status: "submitted", proposed_sale_amount_cents: 100000, proposed_entry_cents: 0, proposed_installment_count: 4, proposed_installment_cents: 25000, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString(), submitted_at: new Date().toISOString() })).data?.[0];
  check("pedido da loja é creditado ao vendedor", app?.field_agent_id === seller.id, JSON.stringify(app?.field_agent_id));
  await rpc(A, "start_application_review", { p_application_id: app.id });
  await rpc(A, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 100000, p_approved_entry_cents: 0, p_approved_installment_count: 4, p_approved_addon_rate_bps: 0, p_valid_until: day(7) });
  const sale = (await service("POST", "/rest/v1/sales", { store_id: storeId, application_id: app.id, created_by: st.id, sale_amount_cents: 100000, entry_cents: 0, installment_count: 4, installment_cents: 25000, total_installments_cents: 100000, pricing_version: 0, status: "active" })).data?.[0];
  const commissions = (await service("GET", `/rest/v1/field_commissions?sale_id=eq.${sale?.id}&select=agent_id,kind,amount_cents,status`)).data ?? [];
  check("venda gera comissão do vendedor (3%)", commissions.some((c) => c.agent_id === seller.id && c.kind === "sale" && c.amount_cents === 3000), JSON.stringify(commissions));
  check("venda gera comissão do coordenador sobre a equipe (1%)", commissions.some((c) => c.agent_id === coord.id && c.kind === "override" && c.amount_cents === 1000));
  await service("POST", "/rest/v1/installments", [{ store_id: storeId, sale_id: sale.id, installment_number: 1, due_on: day(-10), amount_cents: 25000, status: "issued" }], { Prefer: "return=minimal" });

  const sellerPanel = (await rpc(seller.session, "field_panel")).data;
  check("painel do vendedor: comissão a receber", sellerPanel?.commission?.pending_cents === 3000, JSON.stringify(sellerPanel?.commission));
  check("painel do vendedor: ficha com venda feita", sellerPanel?.forms?.[0]?.sale_cents === 100000);
  check("painel do vendedor: cliente em atraso", sellerPanel?.late?.length === 1 && sellerPanel.late[0].days === 10, JSON.stringify(sellerPanel?.late));
  const coordPanel = (await rpc(coord.session, "field_panel")).data;
  check("coordenador vê a equipe e as fichas dela", coordPanel?.team?.some((m) => m.id === seller.id && m.sales_month === 1) && coordPanel?.forms?.some((f) => f.name === name));
  check("coordenador vê atrasos da equipe", coordPanel?.late?.length === 1);
  const otherPanel = (await rpc(seller2.session, "field_panel")).data;
  check("vendedor de outra equipe não vê nada", otherPanel?.forms?.length === 0 && otherPanel?.late?.length === 0);
  check("outra equipe não lê comissões alheias", ((await select(coord2.session, `field_commissions?sale_id=eq.${sale.id}&select=id`)).data ?? []).length === 0);
  check("vendedor vê só a própria comissão", ((await select(seller.session, `field_commissions?sale_id=eq.${sale.id}&select=id`)).data ?? []).length === 1);
  check("loja não lê a equipe de rua", ((await select(st.session, "field_agents?select=user_id")).data ?? []).length === 0);
  check("loja não usa o painel da rua", !(await rpc(st.session, "field_panel")).ok);

  const commissionPayArgs = { p_agent_id: coord.id, p_expected_total_cents: 1000 };
  check("analista não marca comissão paga", !(await rpc(analyst.session, "pay_field_commissions", commissionPayArgs)).ok);
  const early = await rpc(fin.session, "pay_field_commissions", commissionPayArgs);
  check("financeiro não paga comissão antes do aceite", !early.ok, JSON.stringify(early.data));
  const reservation = await rpc(fin.session, "reserve_sale_cancellation", { p_sale_id: sale.id });
  check("financeiro reserva cancelamento da venda", reservation.ok, JSON.stringify(reservation.data));
  const cancelled = reservation.ok ? await rpc(fin.session, "cancel_sale", { p_sale_id: sale.id, p_reason: "Cancelamento QA da venda" }) : reservation;
  check("financeiro cancela a venda pela operação autorizada", cancelled.ok, JSON.stringify(cancelled.data));
  const after = (await service("GET", `/rest/v1/field_commissions?sale_id=eq.${sale.id}&select=agent_id,status`)).data ?? [];
  check("venda cancelada encerra as comissões em aberto", after.length === 2 && after.every((c) => c.status === "cancelled"), JSON.stringify(after));

  // Coordinator manages the own team; the seller rate comes from the admin.
  check("analista não define comissão dos vendedores do coordenador", !(await rpc(analyst.session, "set_field_seller_rate", { p_coordinator_id: coord2.id, p_rate_bps: 250 })).ok);
  check("admin define comissão dos vendedores do coordenador", (await rpc(A, "set_field_seller_rate", { p_coordinator_id: coord2.id, p_rate_bps: 250 })).ok);
  const recruit = await makeUser("rua-recruta");
  check("coordenador adiciona vendedor na equipe", (await rpc(coord2.session, "coordinator_save_seller", { p_user_id: recruit.id, p_full_name: `Recruta QA ${tag}`, p_phone: null, p_active: true })).ok);
  const recruitRow = (await service("GET", `/rest/v1/field_agents?user_id=eq.${recruit.id}&select=coordinator_id,commission_rate_bps,kind`)).data?.[0];
  check("vendedor do coordenador entra com a comissão definida pelo admin", recruitRow?.coordinator_id === coord2.id && recruitRow?.commission_rate_bps === 250 && recruitRow?.kind === "seller", JSON.stringify(recruitRow));
  check("coordenador não altera vendedor de outra equipe", !(await rpc(coord2.session, "coordinator_save_seller", { p_user_id: seller.id, p_full_name: "Troca QA", p_phone: null, p_active: false })).ok);
  check("vendedor não adiciona vendedor", !(await rpc(seller.session, "coordinator_save_seller", { p_user_id: randomUUID(), p_full_name: "Outro QA", p_phone: null, p_active: true })).ok);
  check("coordenador não adiciona usuário de loja", !(await rpc(coord2.session, "coordinator_save_seller", { p_user_id: st.id, p_full_name: "Loja QA", p_phone: null, p_active: true })).ok);
  check("coordenador desativa vendedor da equipe", (await rpc(coord2.session, "coordinator_save_seller", { p_user_id: recruit.id, p_full_name: `Recruta QA ${tag}`, p_phone: null, p_active: false })).ok
    && (await rpc(recruit.session, "field_panel")).ok === false);
  check("analista vê na ficha quem trouxe o cliente", (await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}`, analyst.session)).includes(`Cliente trazido pela equipe de rua: <strong>Vendedor QA ${tag}</strong>`));

  const home = await page(STORE_HOST, "/rua", seller.session);
  check("tela /rua do vendedor", home.includes("Fichas enviadas") && home.includes(name), home.slice(0, 200));
  check("tela de nova ficha lista a loja", (await page(STORE_HOST, "/rua/nova", seller.session)).includes(`Loja Teste QA Rua ${tag}`));
  const coordHome = await page(STORE_HOST, "/rua", coord.session);
  check("tela /rua do coordenador mostra a equipe", coordHome.includes("Minha equipe") && coordHome.includes(`Vendedor QA ${tag}`));
  const opPage = await page(ADMIN_HOST, "/operador/rua", A);
  check("painel do dono lista a equipe de rua", opPage.includes(`Coord QA ${tag}`) && opPage.includes(`Vendedor QA ${tag}`) && opPage.includes("Adicionar pessoa"));
  check("analista vê a equipe sem editar", !(await page(ADMIN_HOST, "/operador/rua", analyst.session)).includes("Adicionar pessoa"));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
