// Credit-bureau consultations: store balance (top-up by Pix webhook, debit, refunds, insufficient balance, admin
// adjustment), permissions and RLS between stores, operator pull paid by CredMaisPay, pages. The provider is not
// needed: finishing is simulated with the service role. With a sandbox key (cpk_test_) one real consultation runs.
// QA data only (cleanup.sql).
import { randomUUID, randomBytes } from "node:crypto";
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
const srpc = (n, a) => call("POST", `/rest/v1/rpc/${n}`, { key: SECRET, token: SECRET, body: a ?? {} });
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
const balance = async (storeId) => Number((await service("GET", `/rest/v1/store_credit_balances?store_id=eq.${storeId}&select=balance_cents`)).data?.[0]?.balance_cents ?? 0);

console.log("\n## Consultas de crédito");
try {
  const admin = await makeUser("bur-admin", { role: "operator", operator_role: "admin" });
  const analyst = await makeUser("bur-an", { role: "operator", operator_role: "analyst" });
  const fin = await makeUser("bur-fin", { role: "operator", operator_role: "finance" });
  const A = admin.session;
  const storeA = (await rpc(A, "create_store", { p_name: `Loja Teste QA Bureau ${tag}`, p_slug: `loja-teste-qa-bur-${tag}` })).data;
  const storeB = (await rpc(A, "create_store", { p_name: `Loja Teste QA Bureau B ${tag}`, p_slug: `loja-teste-qa-burb-${tag}` })).data;
  const owner = await makeUser("bur-loja"), seller = await makeUser("bur-vend"), cashier = await makeUser("bur-caixa"), ownerB = await makeUser("bur-lojab");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeA, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: seller.id, p_store_id: storeA, p_role: "store_staff" });
  await rpc(A, "assign_store_membership", { p_user_id: cashier.id, p_store_id: storeA, p_role: "store_staff" });
  await rpc(A, "assign_store_membership", { p_user_id: ownerB.id, p_store_id: storeB, p_role: "store_admin" });
  ownerB.session = await enrollQaMfa(call, ownerB.session);
  await rpc(owner.session, "set_store_staff_profile", { p_user_id: seller.id, p_profile: "vendedor" });
  await rpc(owner.session, "set_store_staff_profile", { p_user_id: cashier.id, p_profile: "caixa" });

  const settings = (await service("GET", "/rest/v1/platform_settings?singleton=eq.true&select=bureau_markup_bps")).data?.[0];
  const items = Object.fromEntries(((await service("GET", "/rest/v1/bureau_items?active=eq.true&select=code,price_cents")).data ?? []).map((i) => [i.code, Number(i.price_cents)]));
  const storePrice = (code) => Math.floor((items[code] * (10000 + Number(settings.bureau_markup_bps)) + 5000) / 10000);
  check("catálogo tem os itens básicos", items.cpf_receita !== undefined && items.cenprot !== undefined && items.credcadastral !== undefined, JSON.stringify(Object.keys(items)));

  // Admin adjustment.
  check("analista não ajusta saldo", !(await rpc(analyst.session, "adjust_store_credit", { p_store_id: storeA, p_amount_cents: 10000, p_reason: "QA" })).ok);
  check("financeiro não ajusta saldo", !(await rpc(fin.session, "adjust_store_credit", { p_store_id: storeA, p_amount_cents: 10000, p_reason: "QA" })).ok);
  check("admin ajusta saldo com motivo", (await rpc(A, "adjust_store_credit", { p_store_id: storeA, p_amount_cents: 10000, p_reason: `Crédito QA ${tag}` })).data === 10000);
  check("ajuste não deixa saldo negativo", !(await rpc(A, "adjust_store_credit", { p_store_id: storeA, p_amount_cents: -20000, p_reason: "QA negativo" })).ok);
  check("loja não ajusta o próprio saldo", !(await rpc(owner.session, "adjust_store_credit", { p_store_id: storeA, p_amount_cents: 10000, p_reason: "QA" })).ok);

  // Store consultation: validation and debit.
  const doc = cpf();
  const start = (s, args) => rpc(s, "start_store_consultation", { p_request_nonce: randomUUID(), p_document: doc, p_items: ["cpf_receita", "cenprot"], p_cep: null, p_consent: true, ...args });
  check("sem autorização LGPD é recusada", !(await start(owner.session, { p_consent: false })).ok);
  check("CPF inválido é recusado", !(await start(owner.session, { p_document: "12345678900" })).ok);
  check("item de CNPJ para CPF é recusado", !(await start(owner.session, { p_items: ["risco_cnpj"] })).ok);
  check("item que precisa de CEP sem CEP é recusado", !(await start(owner.session, { p_items: ["renda_presumida"] })).ok);
  check("caixa (só financeiro) não consulta", !(await start(cashier.session)).ok);
  check("operador não usa a consulta da loja", !(await start(A)).ok);
  const expected = storePrice("cpf_receita") + storePrice("cenprot");
  const first = await start(seller.session);
  check("vendedor consulta e o saldo é debitado antes", first.ok && await balance(storeA) === 10000 - expected, JSON.stringify(first.data));
  const c1 = first.data;
  const row1 = (await service("GET", `/rest/v1/bureau_consultations?id=eq.${c1}&select=charged_cents,status,store_id,consent_at,source`)).data?.[0];
  check("consulta grava preço da loja com margem por item", Number(row1?.charged_cents) === expected && row1?.status === "processando" && row1?.source === "store" && row1?.consent_at, JSON.stringify(row1));
  const ledger = (await service("GET", `/rest/v1/store_credit_ledger?consultation_id=eq.${c1}&select=kind,amount_cents`)).data ?? [];
  check("extrato registra a consulta", ledger.length === 1 && ledger[0].kind === "consulta" && Number(ledger[0].amount_cents) === -expected);

  // RLS between stores.
  check("loja vê a própria consulta", ((await select(owner.session, `bureau_consultations?id=eq.${c1}&select=id`)).data ?? []).length === 1);
  check("outra loja não vê a consulta", ((await select(ownerB.session, `bureau_consultations?id=eq.${c1}&select=id`)).data ?? []).length === 0);
  check("outra loja não vê o saldo", ((await select(ownerB.session, `store_credit_balances?store_id=eq.${storeA}&select=balance_cents`)).data ?? []).length === 0);
  check("loja sem saldo é recusada (saldo insuficiente)", String((await rpc(ownerB.session, "start_store_consultation", { p_request_nonce: randomUUID(), p_document: doc, p_items: ["cpf_receita"], p_cep: null, p_consent: true })).data?.message ?? "").includes("saldo_insuficiente"));
  check("recusa por saldo não cria consulta", ((await service("GET", `/rest/v1/bureau_consultations?store_id=eq.${storeB}&select=id`)).data ?? []).length === 0);

  // Finish (service role only), partial refund once.
  const finish = (client, id, status, failed) => client("finish_consultation", { p_id: id, p_status: status, p_results: [{ item: "cpf_receita", erro: null, dados: { situacao: "REGULAR" } }], p_provider_cost_cents: items.cpf_receita, p_failed_items: failed, p_error_code: null });
  check("loja não finaliza consulta", !(await finish((n, a) => rpc(owner.session, n, a), c1, "concluido", [])).ok);
  const done = await finish(srpc, c1, "concluido", ["cenprot"]);
  check("item com erro estorna o preço da loja do item", done.ok && Number(done.data) === storePrice("cenprot") && await balance(storeA) === 10000 - storePrice("cpf_receita"), JSON.stringify(done.data));
  const again = await finish(srpc, c1, "concluido", ["cenprot", "cpf_receita"]);
  check("finalizar de novo não estorna outra vez", again.ok && again.data === null && await balance(storeA) === 10000 - storePrice("cpf_receita"));

  const second = (await start(owner.session)).data;
  await srpc("finish_consultation", { p_id: second, p_status: "erro", p_results: null, p_provider_cost_cents: 0, p_failed_items: [], p_error_code: "network_error" });
  const row2 = (await service("GET", `/rest/v1/bureau_consultations?id=eq.${second}&select=refunded_cents,charged_cents,status`)).data?.[0];
  check("falha total estorna tudo", row2?.status === "erro" && Number(row2.refunded_cents) === Number(row2.charged_cents) && await balance(storeA) === 10000 - storePrice("cpf_receita"), JSON.stringify(row2));

  // Reuse: another store consulting the same document and item within the window gets the saved result.
  await rpc(A, "adjust_store_credit", { p_store_id: storeB, p_amount_cents: 5000, p_reason: `Crédito QA B ${tag}` });
  const reused = await rpc(ownerB.session, "start_store_consultation", { p_request_nonce: randomUUID(), p_document: doc, p_items: ["cpf_receita"], p_cep: null, p_consent: true });
  const reusedRow = (await service("GET", `/rest/v1/bureau_consultations?id=eq.${reused.data}&select=status,reused_from,cached_at,charged_cents,provider_cost_cents,results`)).data?.[0];
  check("outra loja recebe o resultado guardado sem nova busca", reused.ok && reusedRow?.status === "concluido" && reusedRow.reused_from === c1 && reusedRow.cached_at && Number(reusedRow.provider_cost_cents) === 0 && reusedRow.results?.length === 1, JSON.stringify(reusedRow));
  check("resultado guardado é cobrado da loja", Number(reusedRow?.charged_cents) === storePrice("cpf_receita") && await balance(storeB) === 5000 - storePrice("cpf_receita"));
  check("item que falhou antes não é reaproveitado", (await service("GET", `/rest/v1/bureau_consultations?id=eq.${(await rpc(ownerB.session, "start_store_consultation", { p_request_nonce: randomUUID(), p_document: doc, p_items: ["cenprot"], p_cep: null, p_consent: true })).data}&select=status`)).data?.[0]?.status === "processando");
  const fresh = await rpc(ownerB.session, "start_store_consultation", { p_request_nonce: randomUUID(), p_document: doc, p_items: ["cpf_receita"], p_cep: null, p_consent: true, p_fresh: true });
  check("consulta nova ignora o resultado guardado", (await service("GET", `/rest/v1/bureau_consultations?id=eq.${fresh.data}&select=status,reused_from`)).data?.[0]?.status === "processando");

  // Top-up by Pix (webhook simulated): credited once.
  check("vendedor não pede recarga", !(await rpc(seller.session, "create_store_credit_topup", { p_amount_cents: 5000 })).ok);
  check("recarga abaixo de R$ 50 é recusada", !(await rpc(cashier.session, "create_store_credit_topup", { p_amount_cents: 4999 })).ok);
  const topup = (await rpc(cashier.session, "create_store_credit_topup", { p_amount_cents: 5000 })).data;
  check("caixa pede recarga", typeof topup === "string");
  check("loja não anexa Pix", !(await rpc(owner.session, "attach_store_credit_topup_charge", { p_topup_id: topup, p_charge_id: "x", p_copy_paste: "x", p_expires_at: new Date(Date.now() + 3600e3).toISOString() })).ok);
  const chargeId = `qa-topup-${tag}`;
  await srpc("attach_store_credit_topup_charge", { p_topup_id: topup, p_charge_id: chargeId, p_copy_paste: "00020126QA", p_expires_at: new Date(Date.now() + 3600e3).toISOString() });
  const before = await balance(storeA);
  const paid = await srpc("record_provider_payment", { p_provider: "asaas", p_event_id: `qa-ev1-${tag}`, p_charge_id: chargeId, p_amount_cents: 5000, p_paid_at: new Date().toISOString() });
  const repeat = await srpc("record_provider_payment", { p_provider: "asaas", p_event_id: `qa-ev2-${tag}`, p_charge_id: chargeId, p_amount_cents: 5000, p_paid_at: new Date().toISOString() });
  check("webhook credita a recarga uma vez", paid.data === "topup_paid" && repeat.data === "duplicate" && await balance(storeA) === before + 5000, `${paid.data} ${repeat.data}`);

  // Operator pull: CPF of the application, no store debit.
  const customer = (await service("POST", "/rest/v1/customers", { store_id: storeA, created_by: owner.id, full_name: `Cliente QA Bureau ${tag}`, cpf: cpf(), birth_date: "1990-05-05", phone: `119${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, email: `c-bur-${tag}@teste.invalid` })).data[0];
  const app = (await service("POST", "/rest/v1/applications", { store_id: storeA, created_by: owner.id, customer_id: customer.id, request_key: randomUUID(), status: "submitted", proposed_sale_amount_cents: 100000, proposed_entry_cents: 0, proposed_installment_count: 4, proposed_installment_cents: 25000, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString(), submitted_at: new Date().toISOString() })).data?.[0];
  const balanceBefore = await balance(storeA);
  check("financeiro não puxa consulta na análise", !(await rpc(fin.session, "start_operator_consultation", { p_request_nonce: randomUUID(), p_application_id: app.id, p_items: ["credcadastral"] })).ok);
  check("loja não puxa consulta da análise", !(await rpc(owner.session, "start_operator_consultation", { p_request_nonce: randomUUID(), p_application_id: app.id, p_items: ["credcadastral"] })).ok);
  const op = await rpc(analyst.session, "start_operator_consultation", { p_request_nonce: randomUUID(), p_application_id: app.id, p_items: ["credcadastral", "cenprot"] });
  const opRow = (await service("GET", `/rest/v1/bureau_consultations?id=eq.${op.data}&select=document,store_id,charged_cents,provider_cost_cents,source`)).data?.[0];
  check("analista puxa consulta com o CPF do cliente", op.ok && opRow?.document === customer.cpf && opRow.store_id === null && opRow.source === "operator", JSON.stringify(op.data));
  check("consulta da análise fica no custo do provedor e não debita a loja", Number(opRow?.charged_cents) === 0 && Number(opRow?.provider_cost_cents) === items.credcadastral + items.cenprot && await balance(storeA) === balanceBefore);
  check("loja não vê a consulta da análise", ((await select(owner.session, `bureau_consultations?id=eq.${op.data}&select=id`)).data ?? []).length === 0);
  await srpc("finish_consultation", { p_id: op.data, p_status: "erro", p_results: null, p_provider_cost_cents: 0, p_failed_items: [], p_error_code: "qa" });
  check("falha na análise não credita loja", await balance(storeA) === balanceBefore);

  // Pages.
  const storePage = await page(STORE_HOST, "/loja/consultas", owner.session);
  check("página /loja/consultas", storePage.includes("Consultas de crédito") && storePage.includes("Saldo para consultas"), storePage.slice(0, 200));
  check("página de preços", (await page(STORE_HOST, "/loja/consultas/precos", owner.session)).includes("Pacotes completos"));
  check("resultado da consulta", (await page(STORE_HOST, `/loja/consultas/${c1}`, owner.session)).includes("REGULAR"));
  check("outra loja não abre o resultado", !(await page(STORE_HOST, `/loja/consultas/${c1}`, ownerB.session)).includes("REGULAR"));
  check("análise mostra o cartão do bureau", (await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}`, analyst.session)).includes("Consulta de crédito (bureau)"));
  check("relatório do operador", (await page(ADMIN_HOST, "/operador/consultas", A)).includes("Receita (margem)"));

  // Real sandbox consultation (only with a cpk_test_ key in this container).
  if ((process.env.ECREDPRO_API_KEY ?? "").startsWith("cpk_test_") && process.env.CRON_SECRET) {
    let doc9 = cpf(); while (!doc9.endsWith("9")) doc9 = cpf();
    const id = (await rpc(owner.session, "start_store_consultation", { p_request_nonce: randomUUID(), p_document: doc9, p_items: ["credcadastral"], p_cep: null, p_consent: true })).data;
    // Sent to the provider like the server does (the key stays in this container); the cron route finishes it.
    const sent = await fetch("https://cred-pro.com/v1/credito", { method: "POST", headers: { Authorization: `Bearer ${process.env.ECREDPRO_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ documento: doc9, itens: ["credcadastral"] }) }).then((r) => r.json()).catch(() => null);
    await srpc("attach_consultation_provider", { p_id: id, p_provider_id: String(sent?.consulta_id ?? sent?.id ?? ""), p_sandbox: true });
    let row = null;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      await fetch("http://127.0.0.1:3000/api/cron/bureau", { method: "POST", headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } }).catch(() => null);
      row = (await service("GET", `/rest/v1/bureau_consultations?id=eq.${id}&select=status,results,sandbox`)).data?.[0];
      if (row?.status !== "processando") break;
    }
    check("sandbox: consulta concluída", row?.status === "concluido" && row.sandbox === true, JSON.stringify(row?.status));
    check("sandbox: CPF final 9 vem com restrições", /restri|pendenc|negativ/i.test(JSON.stringify(row?.results ?? "")));
  } else {
    console.log("(sandbox ecredpro pulado: sem chave cpk_test_)");
  }
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
