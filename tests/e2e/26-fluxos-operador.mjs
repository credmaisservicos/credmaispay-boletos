// Operator flow fixes: one analyst per application, agreement proposal priced by the database, customer list
// paged in the database, role-gated buttons and alerts. QA data only (cleanup.sql).
import { randomUUID, randomBytes } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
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
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
async function makeUser(label, membership) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  if (membership) await service("POST", "/rest/v1/user_memberships", { user_id: c.data.id, active: true, ...membership }, { Prefer: "return=minimal" });
  const { data: session } = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: ["operator", "store_admin"].includes(membership?.role) ? await enrollQaMfa(call, session) : session };
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const page = async (path, s) => (await (await fetch(`${ADMIN_HOST}${path}`, { headers: { cookie: cookie(s) } })).text()).replace(/<!-- -->/g, "");
const cpf = () => { const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)); for (const n of [9, 10]) { const s = d.reduce((a, x, i) => a + x * (n + 1 - i), 0); d.push((s * 10) % 11 % 10); } return d.join(""); };
const phone = () => `119${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

console.log("\n## Fluxos do operador");
try {
  const admin = await makeUser("fx-admin", { role: "operator", operator_role: "admin" });
  const an1 = await makeUser("fx-an1", { role: "operator", operator_role: "analyst" });
  const an2 = await makeUser("fx-an2", { role: "operator", operator_role: "analyst" });
  const fin = await makeUser("fx-fin", { role: "operator", operator_role: "finance" });
  const A = admin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-fx-${tag}` })).data;
  const st = await makeUser("fx-loja");
  await rpc(A, "assign_store_membership", { p_user_id: st.id, p_store_id: storeId, p_role: "store_admin" });
  st.session = await enrollQaMfa(call, st.session);
  const name = `Cliente QA Fluxo ${tag}`;
  const customer = (await service("POST", "/rest/v1/customers", { store_id: storeId, created_by: st.id, full_name: name, cpf: cpf(), birth_date: "1990-01-10", phone: phone(), email: `c-fx-${tag}@teste.invalid` })).data[0];
  const application = (status) => service("POST", "/rest/v1/applications", { store_id: storeId, created_by: st.id, customer_id: customer.id, request_key: randomUUID(), status, proposed_sale_amount_cents: 60000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 22000, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString(), submitted_at: new Date().toISOString() }).then((r) => r.data?.[0]);

  // One analyst per application.
  const app = await application("submitted");
  check("analista 1 assume", (await rpc(an1.session, "start_application_review", { p_application_id: app.id })).ok);
  const assigned = (await service("GET", `/rest/v1/application_assignments?application_id=eq.${app.id}&select=user_id`)).data?.[0];
  check("assumir registra quem analisa", assigned?.user_id === an1.id);
  const terms = { p_approved_sale_amount_cents: 60000, p_approved_entry_cents: 0, p_approved_installment_count: 3, p_approved_addon_rate_bps: 300, p_valid_until: day(7) };
  const other = await rpc(an2.session, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, ...terms });
  check("outro analista não decide", !other.ok && String(other.data?.message).includes("assigned to another operator"), JSON.stringify(other.data));
  const analysisOther = await page(`/operador/analise?id=${app.id}`, an2.session);
  check("modo análise avisa que outra pessoa assumiu", analysisOther.includes("Outra pessoa da equipe assumiu") && !analysisOther.includes('name="action"'));
  const queueOther = await page("/operador/analise", an2.session);
  check("fila do outro analista não traz a solicitação dele", !queueOther.includes(name));
  check("admin pode decidir no lugar", (await rpc(A, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, ...terms })).ok);

  // Restriction and manual limit shown in analysis mode.
  const app2 = await application("submitted");
  await service("POST", "/rest/v1/cpf_restrictions", { cpf: customer.cpf, reason: "QA restrição fluxo" }, { Prefer: "return=minimal" });
  await service("POST", "/rest/v1/cpf_credit_limits", { cpf: customer.cpf, limit_cents: 123400, reason: "QA limite" }, { Prefer: "return=minimal" });
  const analysis = await page(`/operador/analise?id=${app2.id}`, an1.session);
  check("modo análise mostra restrição e limite do CPF", analysis.includes("QA restrição fluxo") && analysis.includes("1.234,00"), analysis.includes("Não foi possível carregar") ? "tela com erro" : "");
  await service("DELETE", `/rest/v1/cpf_restrictions?cpf=eq.${customer.cpf}`, undefined, { Prefer: "return=minimal" });
  await service("DELETE", `/rest/v1/cpf_credit_limits?cpf=eq.${customer.cpf}`, undefined, { Prefer: "return=minimal" });

  // Agreement proposal priced by the database.
  const sale = (await service("POST", "/rest/v1/sales", { store_id: storeId, application_id: app.id, created_by: st.id, sale_amount_cents: 60000, entry_cents: 0, installment_count: 3, installment_cents: 20000, total_installments_cents: 60000, pricing_version: 0, status: "active" })).data?.[0];
  const inst = (await service("POST", "/rest/v1/installments", [1, 2, 3].map((n) => ({ store_id: storeId, sale_id: sale?.id, installment_number: n, due_on: day(-60 + n * 30), amount_cents: 20000, status: "issued" })))).data;
  const late = inst.filter((row) => row.due_on < day(0)).map((row) => row.id);
  const proposal = await rpc(fin.session, "create_agreement_proposal", { p_sale_id: sale.id, p_installment_ids: late, p_discount_bps: 0, p_entry_cents: 0, p_installment_count: 2, p_first_due_on: day(10), p_total_cents: 1, p_part_cents: 1, p_note: null });
  const saved = (await service("GET", `/rest/v1/agreement_proposals?id=eq.${proposal.data}&select=total_cents,part_cents`)).data?.[0];
  check("proposta usa o total calculado no banco", proposal.ok && saved?.total_cents >= 20000 * late.length && saved?.part_cents === Math.ceil(saved.total_cents / 2), JSON.stringify(proposal.data ?? saved));
  check("analista não cria proposta", !(await rpc(an1.session, "create_agreement_proposal", { p_sale_id: sale.id, p_installment_ids: late, p_discount_bps: 0, p_entry_cents: 0, p_installment_count: 2, p_first_due_on: day(10), p_total_cents: 1, p_part_cents: 1, p_note: null })).ok);
  // Accepted proposal: the agreement charges the late fees of the proposal day, so the totals match.
  await service("PATCH", `/rest/v1/agreement_proposals?id=eq.${proposal.data}`, { status: "accepted" }, { Prefer: "return=minimal" });
  check("financeiro confirma a proposta aceita", (await rpc(fin.session, "confirm_agreement_proposal", { p_id: proposal.data })).ok);
  const agreement = (await service("GET", `/rest/v1/agreements?sale_id=eq.${sale.id}&select=total_cents`)).data?.[0];
  check("acordo tem o mesmo total da proposta", agreement?.total_cents === saved?.total_cents, `${agreement?.total_cents} vs ${saved?.total_cents}`);

  // Customer list paged in the database.
  const list = await rpc(an1.session, "operator_customer_list", { p_search: name, p_filter: null, p_limit: 50, p_offset: 0 });
  check("lista de clientes do banco acha o cliente", list.ok && list.data?.total === 1 && list.data?.rows?.[0]?.cpf === customer.cpf, JSON.stringify(list.data).slice(0, 200));
  check("filtro em atraso no banco", (await rpc(an1.session, "operator_customer_list", { p_search: name, p_filter: "atraso", p_limit: 50, p_offset: 0 })).data?.total === 0);
  check("loja não usa a lista de clientes da rede", !(await rpc(st.session, "operator_customer_list", { p_search: null, p_filter: null, p_limit: 5, p_offset: 0 })).ok);
  // The old ?ver=<CPF> answers a real 307 to the sealed reference (fetch follows it below).
  const legacy = await fetch(`${ADMIN_HOST}/operador/clientes?q=${encodeURIComponent(name)}&ver=${customer.cpf}`, { headers: { cookie: cookie(an1.session) }, redirect: "manual" });
  check("CPF na URL vira referência selada", legacy.status === 307 && /[?&]ver=[A-Za-z0-9_-]{50,}/.test(legacy.headers.get("location") ?? "") && !(legacy.headers.get("location") ?? "").includes(customer.cpf));
  const customersPage = await page(`/operador/clientes?q=${encodeURIComponent(name)}&ver=${customer.cpf}`, an1.session);
  check("tela de clientes lista pelo banco", customersPage.includes(name) && customersPage.includes("Abrir ficha"), customersPage.includes("Não foi possível carregar") ? "tela com erro" : "");

  // Role-gated buttons.
  const storePageAnalyst = await page(`/operador/lojas/${storeId}?aba=config`, an1.session);
  // The store starts a payout account change; an operator administrator only registers the first account.
  check("analista não vê convite nem troca de conta de repasse", storePageAnalyst.includes("Só administradores convidam usuários") && (storePageAnalyst.includes("O administrador cadastra a primeira conta") || storePageAnalyst.includes("inicia a troca no painel")));
  const storePageFinance = await page(`/operador/lojas/${storeId}?aba=config`, fin.session);
  check("financeiro não cadastra a conta de repasse", !storePageFinance.includes("Conferi a conta com a loja") && (storePageFinance.includes("O administrador cadastra a primeira conta") || storePageFinance.includes("Consultar solicitações de troca")));
  check("analista não vê envio de cobrança em lote", !(await page("/operador/cobranca-hoje", an1.session)).includes("Enviar cobrança (até 40)"));
  const holidaysAnalyst = await page("/operador/configuracoes/feriados", an1.session); // /operador/feriados redirects after streaming starts
  check("analista vê feriados sem editar", holidaysAnalyst.includes("Só administradores incluem ou removem feriados") && !holidaysAnalyst.includes("Adicionar"));
  const queueFinance = await page("/operador/fila", fin.session);
  check("financeiro não vê pausa nem meta da fila", !queueFinance.includes("Avisar lojas (pausa)") && !queueFinance.includes("Meta de resposta:"));
  const queueAdmin = await page("/operador/fila", A);
  check("admin vê pausa e meta da fila", queueAdmin.includes("Avisar lojas (pausa)") && queueAdmin.includes("Meta de resposta:"));
  check("fechamento: meta só para admin", !(await page("/operador/fechamento", an1.session)).includes("Meta mensal de vendas") && (await page("/operador/fechamento", A)).includes("Meta mensal de vendas"));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
