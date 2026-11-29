// Asaas sandbox: every payment method through the real app (server actions and customer routes), the
// payment simulated in the sandbox, the webhook back to the app, then the payouts. Runs only with
// ASAAS_ENV=sandbox. The store (loja-sandbox-asaas-*) and its financial records are kept and the store is
// deactivated at the end: financial operations are never deleted. Not part of run-tests.sh.
// Run this file with _operator-mfa.mjs in the same directory, against the isolated Asaas sandbox app.
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { enrollQaMfa } from "./_operator-mfa.mjs";

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const ASAAS = "https://api-sandbox.asaas.com/v3";
if (process.env.ASAAS_ENV !== "sandbox" || process.env.ASAAS_ENABLED !== "true") { console.log("Asaas não está em sandbox: teste não executado."); process.exit(1); }
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const qaUserIds = [];
const group = (name) => results.push(`\n## ${name}`);
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; return ok; };
const note = (text) => results.push(`     ${text}`);
const day = (o = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + o * 86400000));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rows = async (p) => (await service("GET", `/rest/v1/${p}`)).data ?? [];
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
async function appPost(path, body) {
  const r = await fetch(`${STORE_HOST}${path}`, { method: "POST", headers: { Origin: STORE_HOST, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null) };
}
async function makeUser(label) {
  const email = `sandbox-asaas-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  if (!c.ok || typeof c.data?.id !== "string") throw new Error("Falha ao criar usuário de sandbox");
  qaUserIds.push(c.data.id);
  const l = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  if (!l.ok || !l.data?.access_token) throw new Error("Falha ao autenticar usuário de sandbox");
  return { id: c.data.id, session: l.data };
}
async function makeOperator(label, role) {
  const u = await makeUser(label);
  await service("POST", "/rest/v1/user_memberships", { user_id: u.id, role: "operator", operator_role: role, active: true }, { Prefer: "return=minimal" });
  u.session = await enrollQaMfa(call, u.session);
  return u;
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };

// Server actions are called as the browser does: Next-Action id from the build manifest, arguments encoded as a reply.
const manifest = JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8")).node;
const actionId = (name) => Object.entries(manifest).find(([, value]) => value.exportedName === name)?.[0];
// Posted like a form without JavaScript: plain fields plus the action id (useActionState forms also carry the
// bound previous state), so the result is a 303 redirect or the page rendered with the action state.
async function action(host, path, session, name, fields, previous) {
  const id = actionId(name);
  if (!id) return { status: 0, redirect: "", text: "", error: `action ${name} não encontrada` };
  const form = new FormData();
  if (previous === undefined) form.set(`$ACTION_ID_${id}`, "");
  else { form.set("$ACTION_REF_1", ""); form.set("$ACTION_1:0", JSON.stringify({ id, bound: "$@1" })); form.set("$ACTION_1:1", JSON.stringify([previous])); }
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  const r = await fetch(`${host}${path}`, { method: "POST", redirect: "manual", body: form, headers: { cookie: cookie(session), Origin: host } });
  const text = await r.text();
  return { status: r.status, redirect: r.headers.get("location") ?? r.headers.get("x-action-redirect") ?? "", text };
}

const asaas = async (method, path, body) => {
  const r = await fetch(`${ASAAS}${path}`, { method, headers: { access_token: process.env.ASAAS_API_KEY, "User-Agent": "credmaispay-qa", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
};
const cpfDigits = () => { const n = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)); for (const size of [9, 10]) { const sum = n.slice(0, size).reduce((acc, d, i) => acc + d * (size + 1 - i), 0); const r = (sum * 10) % 11; n.push(r === 10 ? 0 : r); } return n.join(""); };
const cnpjDigits = () => { const n = [...Array.from({ length: 8 }, () => Math.floor(Math.random() * 10)), 0, 0, 0, 1]; for (const weights of [[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]) { const sum = weights.reduce((acc, w, i) => acc + w * n[i], 0); const r = sum % 11; n.push(r < 2 ? 0 : 11 - r); } return n.join(""); };
const operations = (storeId) => rows(`asaas_operations?store_id=eq.${storeId}&select=id,kind,billing_type,amount_cents,remote_id,state,target_reference,created_at&order=created_at`);
async function waitFor(label, probe, seconds = 120) {
  for (let i = 0; i < seconds / 4; i++) { const value = await probe(); if (value) return value; await pause(4000); }
  return null;
}
async function confirmRemote(op) {
  const r = await asaas("POST", `/sandbox/payment/${op.remote_id}/confirm`, {});
  return r.ok ? "" : `HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`;
}

let storeId = null;
try {
  group("Preparação (loja, equipe e cliente de teste)");
  const admin = await makeOperator("admin", "admin"), analyst = await makeOperator("analista", "analyst"), finance = await makeOperator("financeiro", "finance");
  const A = admin.session, AN = analyst.session, FI = finance.session;
  storeId = (await rpc(A, "create_store", { p_name: `Loja Sandbox Asaas ${tag}`, p_slug: `loja-sandbox-asaas-${tag}` })).data;
  check("loja de teste criada", typeof storeId === "string");
  // The store is the payer of its own fees and top-ups, so it needs its CNPJ.
  const registration = await rpc(A, "update_store_registration", { p_store_id: storeId, p_data: { name: `Loja Sandbox Asaas ${tag}`, person_type: "pj", cnpj: cnpjDigits(), legal_name: `Loja Sandbox Asaas ${tag} LTDA`, segment: "moveis", responsible_name: "Responsável Sandbox", responsible_phone: "11999990000", phone: "1133334444", email: `loja-${tag}@teste.invalid`, postal_code: "01001000", address_line: "Praça da Sé", address_number: "1", neighborhood: "Sé", city: "São Paulo", state: "SP" } });
  check("cadastro completo da loja (CNPJ)", registration.ok, JSON.stringify(registration.data).slice(0, 160));
  const owner = await makeUser("loja");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  const S = owner.session;
  // Fictitious recipient documented for successful Asaas sandbox transfers.
  const pixKey = "cliente-a00001@pix.bcb.gov.br";
  check("conta de recebimento (Pix sandbox) cadastrada", (await rpc(A, "set_store_payout_destination", { p_store_id: storeId, p_method: "pix", p_destination: pixKey, p_pix_key_type: "EMAIL" })).ok);
  await rpc(A, "save_contract_template", { p_body: "QA SANDBOX {{cliente}} CPF {{cpf}} valor {{valor_venda}} em {{parcelas}}x. Vencimentos: {{vencimentos}}. Multa {{multa}} juros {{juros}}. Total a prazo {{total_a_prazo}}. Multa {{multa}}, juros {{juros}}, CET {{cet_anual}}. Credora {{credora}} ({{documento_credora}})." });

  const cpf = cpfDigits();
  const customer = (await call("POST", "/rest/v1/customers", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: owner.id, full_name: `Cliente Sandbox ${tag}`, cpf, birth_date: "1990-05-10", phone: "11999990000", email: `sandbox-${tag}@teste.invalid`, postal_code: "01001000", address_line: "Praça da Sé", address_number: "1", neighborhood: "Sé", city: "São Paulo", state: "SP" } })).data?.[0];
  check("cliente cadastrado", Boolean(customer?.id));
  // One approved sale with entry; a second one for bundle and payoff.
  async function makeSale(entry, count, installment, firstDue) {
    const app = (await call("POST", "/rest/v1/applications", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: owner.id, customer_id: customer.id, request_key: randomUUID(), proposed_sale_amount_cents: 60000, proposed_entry_cents: entry, proposed_installment_count: count, proposed_installment_cents: installment, proposed_payment_frequency: "monthly", proposed_first_due_on: firstDue, consent_at: new Date().toISOString() } })).data?.[0];
    if (!app) return null;
    await service("PATCH", `/rest/v1/applications?id=eq.${app.id}`, { status: "submitted", submitted_at: new Date().toISOString() }, { Prefer: "return=minimal" });
    await rpc(AN, "start_application_review", { p_application_id: app.id });
    const approved = await rpc(AN, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: "Teste sandbox Asaas", p_approved_sale_amount_cents: 60000, p_approved_entry_cents: entry, p_approved_installment_count: count, p_approved_addon_rate_bps: 300, p_valid_until: day(7) });
    const sale = await rpc(S, "complete_sale", { p_application_id: app.id, p_first_due_on: firstDue });
    return { app, saleId: approved.ok && sale.ok ? sale.data : null, error: approved.ok ? JSON.stringify(sale.data).slice(0, 200) : JSON.stringify(approved.data).slice(0, 200) };
  }
  async function acceptSale(sale) {
    const link = (await rpc(S, "create_portal_link", { p_sale_id: sale.saleId })).data;
    const contract = (await rows(`sale_contracts?sale_id=eq.${sale.saleId}&select=body_sha256`))[0];
    return appPost("/api/contratos/aceite", {
      token: link, full_name: `Cliente Sandbox ${tag}`, sha256: contract?.body_sha256, accepted: true,
    });
  }
  const saleA = await makeSale(10000, 3, 18000, day(20));
  check("venda A (com entrada) concluída", typeof saleA?.saleId === "string", saleA?.error);
  const saleB = await makeSale(0, 3, 21000, day(20));
  check("venda B concluída", typeof saleB?.saleId === "string", saleB?.error);
  check("antecipação não liberada sem contrato aceito", (await rows(`store_payouts?sale_id=eq.${saleA.saleId}&source=eq.advance&select=id`)).length === 0);
  for (const [label, sale] of [["A", saleA], ["B", saleB]]) {
    const accepted = await acceptSale(sale);
    if (!check(`contrato da venda ${label} aceito antes da cobrança`, accepted.data?.result === "accepted", `HTTP ${accepted.status} ${accepted.data?.result ?? ""}`)) {
      throw new Error("O aceite do contrato é necessário para a prova de cobrança.");
    }
  }
  const instA = await rows(`installments?sale_id=eq.${saleA.saleId}&select=id,installment_number,amount_cents,status&order=installment_number`);
  const instB = await rows(`installments?sale_id=eq.${saleB.saleId}&select=id,installment_number,amount_cents,status&order=installment_number`);

  // Customer session as the app opens it (code login), only for this QA customer.
  const code = String(100000 + (randomBytes(3).readUIntBE(0, 3) % 900000));
  const hash = (value) => createHmac("sha256", process.env.CRON_SECRET ?? SECRET ?? "").update(`cliente:${cpf}:${value}`).digest("hex");
  await call("POST", "/rest/v1/rpc/start_customer_login", { key: SECRET, token: SECRET, body: { p_cpf: cpf, p_code_hash: hash(code) } });
  const customerToken = randomBytes(32).toString("base64url");
  const login = await call("POST", "/rest/v1/rpc/verify_customer_login", { key: SECRET, token: SECRET, body: { p_cpf: cpf, p_code_hash: hash(code), p_token_hash: sha256(customerToken), p_user_agent: "qa-sandbox" } });
  check("sessão do cliente aberta", login.data === "ok", JSON.stringify(login.data));
  const customerPost = (path, body) => fetch(`${STORE_HOST}${path}`, { method: "POST", headers: { cookie: `__Host-cmp_cliente=${customerToken}`, "Content-Type": "application/json", Origin: STORE_HOST }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => null) }));

  group("Emissão em cada método (app → Asaas sandbox)");
  const entry = await action(ADMIN_HOST, `/operador/solicitacoes/${saleA.app.id}`, FI, "createEntryCharge", { sale_id: saleA.saleId, application_id: saleA.app.id });
  check("Pix da entrada emitido pelo financeiro", entry.redirect.includes("entrada=1"), `${entry.status} ${entry.redirect} ${entry.error ?? ""}`);
  const boleto = await action(ADMIN_HOST, `/operador/solicitacoes/${saleA.app.id}`, FI, "emitAsaasBoleto", { id: instA[0].id, kind: "installment", confirm: "yes" }, {});
  check("boleto da parcela 1 emitido", boleto.status === 200 && !/Confira a cobrança|Entre com um perfil|Não foi possível/.test(boleto.text), `${boleto.status} ${boleto.text.match(/Confira[^<]{0,80}|Não foi possível[^<]{0,120}/)?.[0] ?? ""}`);
  const pixInst = await customerPost("/api/cliente/pix", { sale_id: saleB.saleId, number: 3 });
  check("Pix individual da parcela 3 pelo app do cliente", pixInst.status === 200 && Boolean(pixInst.data?.payload ?? pixInst.data?.copy_paste ?? pixInst.data?.pix_copy_paste ?? pixInst.data), `${pixInst.status} ${JSON.stringify(pixInst.data).slice(0, 160)}`);
  // Bundle needs overdue installments: move sale B's first two due dates to the past (QA data only).
  for (const item of instB.slice(0, 2)) await service("PATCH", `/rest/v1/installments?id=eq.${item.id}`, { due_on: day(-3 - item.installment_number) }, { Prefer: "return=minimal" });
  const bundle = await customerPost("/api/cliente/pix-lote", { sale_id: saleB.saleId, numbers: [1, 2] });
  check("Pix em lote (parcelas 1 e 2 vencidas da venda B)", bundle.status === 200, `${bundle.status} ${JSON.stringify(bundle.data).slice(0, 160)}`);
  const fees = [
    { id: randomUUID(), store_id: storeId, kind: "monthly", reference_month: `${day(0).slice(0, 7)}-01`, amount_cents: 9990, due_on: day(0), status: "open" },
    { id: randomUUID(), store_id: storeId, kind: "setup", reference_month: `${day(0).slice(0, 7)}-01`, amount_cents: 9990, due_on: day(0), status: "open" },
  ];
  const feeInsert = await service("POST", "/rest/v1/store_fees", fees, { Prefer: "return=minimal" });
  check("mensalidade e adesão de teste lançadas", feeInsert.ok, JSON.stringify(feeInsert.data).slice(0, 200));
  const feePix = await action(ADMIN_HOST, "/operador/mensalidades", FI, "createStoreFeeCharge", { fee_id: fees[0].id });
  check("Pix da mensalidade emitido", feePix.redirect.includes("pix=1"), `${feePix.status} ${feePix.redirect}`);
  const feeBoleto = await action(ADMIN_HOST, "/operador/mensalidades", FI, "emitAsaasBoleto", { id: fees[1].id, kind: "fee", confirm: "yes" }, {});
  check("boleto da taxa de adesão emitido", feeBoleto.status === 200 && !/Confira a cobrança|Entre com um perfil|Não foi possível/.test(feeBoleto.text), `${feeBoleto.status} ${feeBoleto.text.match(/Confira[^<]{0,80}|Não foi possível[^<]{0,120}/)?.[0] ?? ""}`);
  const topup = await action(STORE_HOST, "/loja/consultas/recarga", S, "createStoreCreditTopup", { amount: "50,00" });
  check("Pix de recarga de consultas emitido pela loja", topup.redirect.includes("pix=1"), `${topup.status} ${topup.redirect}`);

  const issued = (await operations(storeId)).filter((op) => op.kind === "charge");
  note(`cobranças no Asaas: ${issued.map((op) => `${op.billing_type}:${op.state}:${op.amount_cents}`).join(", ")}`);
  check("todas as cobranças criadas no sandbox (com id remoto)", issued.length >= 7 && issued.every((op) => op.remote_id && op.state === "created"), `${issued.length} cobrança(s)`);

  group("Pagamento simulado no sandbox → webhook → baixa no app");
  for (const op of issued.filter((item) => item.remote_id)) {
    const error = await confirmRemote(op);
    check(`sandbox confirma ${op.billing_type} de ${(op.amount_cents / 100).toFixed(2)}`, !error, error);
  }
  const paidIndividual = await waitFor("boleto e Pix individual", async () => { const a = await rows(`installments?sale_id=eq.${saleA.saleId}&select=installment_number,status&order=installment_number`); const b = await rows(`installments?sale_id=eq.${saleB.saleId}&select=installment_number,status&order=installment_number`); return a[0]?.status === "paid" && b[2]?.status === "paid" ? true : null; });
  check("boleto A1 e Pix individual B3 baixados", Boolean(paidIndividual));
  const entryPaid = await waitFor("entrada", async () => (await rows(`sales?id=eq.${saleA.saleId}&select=entry_status`))[0]?.entry_status === "paid");
  check("entrada baixada", Boolean(entryPaid));
  const bundlePaid = await waitFor("lote", async () => { const list = await rows(`installments?sale_id=eq.${saleB.saleId}&select=installment_number,status&order=installment_number`); return list[0]?.status === "paid" && list[1]?.status === "paid"; });
  check("Pix em lote baixou as duas parcelas", Boolean(bundlePaid));
  const feesPaid = await waitFor("mensalidades", async () => { const list = await rows(`store_fees?store_id=eq.${storeId}&select=status`); return list.length === 2 && list.every((fee) => fee.status === "paid"); });
  check("mensalidade (Pix) e adesão (boleto) baixadas", Boolean(feesPaid));
  const topupPaid = await waitFor("recarga", async () => (await rows(`store_credit_topups?store_id=eq.${storeId}&select=status`)).some((row) => row.status === "paid"));
  check("recarga de consultas creditada", Boolean(topupPaid));
  const receipts = await rows(`asaas_receipts?operation_id=in.(${issued.map((op) => op.id).join(",")})&select=gross_cents,fee_cents`);
  check("tarifas do Asaas registradas à parte", receipts.length >= 1, `${receipts.length} recebimento(s)`);

  group("Quitação antecipada");
  const payoffSale = await makeSale(0, 3, 21000, day(20));
  check("venda de teste para quitação concluída", typeof payoffSale?.saleId === "string", payoffSale?.error);
  const payoffContract = await acceptSale(payoffSale);
  check("contrato da quitação aceito", payoffContract.data?.result === "accepted", `HTTP ${payoffContract.status}`);
  const payoff = await customerPost("/api/cliente/quitacao", { sale_id: payoffSale.saleId });
  check("Pix de quitação emitido", payoff.status === 200, `${payoff.status} ${JSON.stringify(payoff.data).slice(0, 160)}`);
  const payoffOp = (await operations(storeId)).filter((op) => op.kind === "charge" && !issued.some((item) => item.id === op.id)).at(-1);
  if (payoffOp?.remote_id) check("sandbox confirma a quitação", !(await confirmRemote(payoffOp)));
  const salePaid = await waitFor("quitação", async () => { const list = await rows(`installments?sale_id=eq.${payoffSale.saleId}&select=status`); return list.length && list.every((item) => item.status === "paid"); });
  check("quitação baixou todas as parcelas", Boolean(salePaid));

  group("Entrada no cartão e em dinheiro (Pix da loja)");
  const saleC = await makeSale(10000, 3, 18000, day(20));
  const saleD = await makeSale(10000, 3, 18000, day(20));
  check("vendas C e D concluídas", typeof saleC?.saleId === "string" && typeof saleD?.saleId === "string");
  for (const [label, sale] of [["C", saleC], ["D", saleD]]) {
    const accepted = await acceptSale(sale);
    check(`contrato da venda ${label} aceito`, accepted.data?.result === "accepted", `HTTP ${accepted.status}`);
  }
  const firstPix = await action(ADMIN_HOST, `/operador/solicitacoes/${saleC.app.id}`, FI, "createEntryCharge", { sale_id: saleC.saleId, application_id: saleC.app.id, method: "customer_pix" });
  const cardSwitch = await action(ADMIN_HOST, `/operador/solicitacoes/${saleC.app.id}`, FI, "createEntryCharge", { sale_id: saleC.saleId, application_id: saleC.app.id, method: "card" });
  check("troca do Pix do cliente para cartão", firstPix.redirect.includes("entrada=1") && cardSwitch.redirect.includes("entrada=1"), `${firstPix.redirect} | ${cardSwitch.redirect}`);
  const saleCRow = (await rows(`sales?id=eq.${saleC.saleId}&select=entry_charge_method,entry_pix_copy_paste`))[0];
  check("venda C guarda o link de pagamento com cartão", saleCRow?.entry_charge_method === "card" && String(saleCRow.entry_pix_copy_paste).startsWith("https://"), JSON.stringify(saleCRow));
  const cOps = (await operations(storeId)).filter((op) => op.target_reference === `entry:${saleC.saleId}`);
  check("Pix anterior encerrado e cobrança no cartão criada", cOps.some((op) => op.billing_type === "PIX" && op.state === "closed") && cOps.some((op) => op.billing_type === "CREDIT_CARD" && op.state === "created"), cOps.map((op) => `${op.billing_type}:${op.state}`).join(","));
  const cash = await action(STORE_HOST, `/loja/solicitacoes/${saleD.app.id}/venda`, S, "createSaleEntryPix", { sale_id: saleD.saleId, application_id: saleD.app.id, method: "store_pix" });
  check("loja gera o Pix da entrada recebida em dinheiro", cash.status === 303 && cash.redirect === `/loja/solicitacoes/${saleD.app.id}/venda`,  `${cash.status} ${cash.redirect}`);
  const saleDRow = (await rows(`sales?id=eq.${saleD.saleId}&select=entry_charge_method`))[0];
  check("venda D marcada como Pix da loja", saleDRow?.entry_charge_method === "store_pix", JSON.stringify(saleDRow));
  for (const op of (await operations(storeId)).filter((item) => [`entry:${saleC.saleId}`, `entry:${saleD.saleId}`].includes(item.target_reference) && item.state === "created" && item.remote_id)) {
    const error = await confirmRemote(op);
    check(`sandbox confirma entrada ${op.billing_type}`, !error, error);
  }
  const cdPaid = await waitFor("entradas C e D", async () => {
    const list = await rows(`sales?id=in.(${saleC.saleId},${saleD.saleId})&select=entry_status,entry_charge_method`);
    return list.some((row) => row.entry_status === "paid" && row.entry_charge_method === "card")
      && list.some((row) => row.entry_status === "paid" && row.entry_charge_method === "store_pix");
  });
  check("entrada no cartão (na confirmação) e Pix da loja baixados", Boolean(cdPaid));

  group("Cancelamento de venda e acordo com cobrança aberta");
  const lifecycleFinance = await makeOperator("ciclo", "finance");
  const fin = lifecycleFinance.session;
  const installment = async (sale) => (await rows(`installments?sale_id=eq.${sale.saleId}&select=id&order=installment_number&limit=1`))[0];
  const charge = async (reference) => (await operations(storeId)).findLast((item) => item.target_reference === reference && item.remote_id);
  const emit = (sale, id, kind = "installment") => action(ADMIN_HOST, `/operador/solicitacoes/${sale.app.id}`, fin, "emitAsaasBoleto", { id, kind, confirm: "yes" }, {});
  const cancelledAtProvider = async (operation) => {
    const remote = await asaas("GET", `/payments/${operation.remote_id}`);
    return remote.ok && (remote.data?.deleted === true || ["DELETED", "CANCELLED"].includes(remote.data?.status));
  };
  const cancelledSale = await makeSale(0, 3, 21000, day(20));
  const negotiatedSale = await makeSale(0, 3, 21000, day(20));
  for (const sale of [cancelledSale, negotiatedSale]) {
    if (!sale?.saleId || (await acceptSale(sale)).data?.result !== "accepted") throw new Error("Venda de ciclo sem aceite no sandbox.");
  }
  const cancelledInstallment = await installment(cancelledSale);
  await emit(cancelledSale, cancelledInstallment.id);
  const cancelledCharge = await charge(`installment:${cancelledInstallment.id}`);
  if (!cancelledCharge) throw new Error("Boleto original do cancelamento não encontrado.");
  const cancellation = await action(ADMIN_HOST, `/operador/solicitacoes/${cancelledSale.app.id}`, fin, "cancelSale", {
    sale_id: cancelledSale.saleId, application_id: cancelledSale.app.id, reason: "Cancelamento sintético de homologação", confirm: "yes",
  });
  const cancelledSaleRow = (await rows(`sales?id=eq.${cancelledSale.saleId}&select=status`))[0];
  const cancelledInstallments = await rows(`installments?sale_id=eq.${cancelledSale.saleId}&select=status`);
  check("venda e parcelas canceladas sem baixa", cancellation.redirect.includes("cancelado=1")
    && cancelledSaleRow?.status === "cancelled" && cancelledInstallments.length === 3 && cancelledInstallments.every((row) => row.status === "cancelled"), `HTTP ${cancellation.status}`);
  check("boleto da venda cancelado no Asaas", await cancelledAtProvider(cancelledCharge));

  const negotiatedInstallment = await installment(negotiatedSale);
  await emit(negotiatedSale, negotiatedInstallment.id);
  const oldCharge = await charge(`installment:${negotiatedInstallment.id}`);
  if (!oldCharge) throw new Error("Boleto original do acordo não encontrado.");
  const agreement = await action(ADMIN_HOST, `/operador/solicitacoes/${negotiatedSale.app.id}`, fin, "createAgreement", {
    sale_id: negotiatedSale.saleId, application_id: negotiatedSale.app.id, installment_ids: negotiatedInstallment.id,
    discount_percent: "0", entry: "0", installment_count: "1", first_due_on: day(10), note: "Acordo sintético de homologação",
  }, {});
  const agreementRow = (await rows(`agreements?sale_id=eq.${negotiatedSale.saleId}&select=id,status`))[0];
  if (!check("acordo formalizado no app", agreement.redirect.includes("acordo=1") && agreementRow?.status === "active", `HTTP ${agreement.status}`)) {
    throw new Error("Não foi possível validar as cobranças do acordo.");
  }
  check("boleto antigo encerrado no Asaas antes da cobrança do acordo", await cancelledAtProvider(oldCharge));
  const agreementPart = (await rows(`agreement_installments?agreement_id=eq.${agreementRow.id}&select=id&limit=1`))[0];
  await emit(negotiatedSale, agreementPart.id, "agreement_installment");
  const agreementCharge = await charge(`agreement_installment:${agreementPart.id}`);
  if (!agreementCharge) throw new Error("Boleto do acordo não encontrado.");
  const agreementPaymentError = await confirmRemote(agreementCharge);
  check("sandbox confirma o pagamento do acordo", !agreementPaymentError, agreementPaymentError);
  const agreementStatus = async () => (await rows(`agreement_installments?id=eq.${agreementPart.id}&select=status`))[0]?.status;
  check("webhook dá baixa na parcela do acordo", Boolean(await waitFor("baixa do acordo", async () => await agreementStatus() === "paid")));
  const receiptEvent = await waitFor("registro do webhook do acordo", async () =>
    (await rows(`asaas_webhook_log?remote_id=eq.${agreementCharge.remote_id}&event_type=eq.PAYMENT_RECEIVED&processed_at=not.is.null&select=event_id,processed_at`))[0], 30);
  if (receiptEvent?.event_id?.startsWith("sandbox:") && process.env.ASAAS_WEBHOOK_TOKEN) {
    const repeat = await fetch(`${STORE_HOST}/api/webhooks/asaas`, {
      method: "POST", headers: { "Content-Type": "application/json", "asaas-access-token": process.env.ASAAS_WEBHOOK_TOKEN },
      body: JSON.stringify({ id: receiptEvent.event_id.slice("sandbox:".length), event: "PAYMENT_RECEIVED", payment: { id: agreementCharge.remote_id } }),
    });
    const repeatedEvent = await repeat.json().catch(() => null);
    const log = await rows(`asaas_webhook_log?event_id=eq.${encodeURIComponent(receiptEvent.event_id)}&select=processed_at`);
    const receipts = await rows(`asaas_receipts?operation_id=eq.${agreementCharge.id}&select=operation_id`);
    check("reentrega controlada do evento mantém uma única baixa", repeat.ok && repeatedEvent?.outcome === "duplicate" &&
      log.length === 1 && log[0].processed_at === receiptEvent.processed_at && receipts.length === 1 && await agreementStatus() === "paid");
  } else {
    check("registro original do webhook do acordo disponível para reentrega", false);
  }

  group("Cancelamento do acordo com boleto em aberto");
  const reversibleSale = await makeSale(0, 3, 21000, day(20));
  if (!reversibleSale?.saleId || (await acceptSale(reversibleSale)).data?.result !== "accepted") {
    throw new Error("Venda de cancelamento de acordo sem aceite no sandbox.");
  }
  const originalPart = await installment(reversibleSale);
  const reversiblePath = `/operador/solicitacoes/${reversibleSale.app.id}`;
  const createdAgreement = await action(ADMIN_HOST, reversiblePath, fin, "createAgreement", {
    sale_id: reversibleSale.saleId, application_id: reversibleSale.app.id, installment_ids: originalPart.id,
    discount_percent: "0", entry: "0", installment_count: "1", first_due_on: day(10), note: "Acordo sintético para cancelar",
  }, {});
  const reversible = (await rows(`agreements?sale_id=eq.${reversibleSale.saleId}&select=id,status`))[0];
  if (!createdAgreement.redirect.includes("acordo=1") || reversible?.status !== "active") {
    throw new Error("Acordo para cancelamento não foi criado.");
  }
  const reversiblePart = (await rows(`agreement_installments?agreement_id=eq.${reversible.id}&select=id&limit=1`))[0];
  await emit(reversibleSale, reversiblePart.id, "agreement_installment");
  const reversibleCharge = await charge(`agreement_installment:${reversiblePart.id}`);
  if (!reversibleCharge) throw new Error("Boleto do acordo a cancelar não encontrado.");
  const reversed = await action(ADMIN_HOST, reversiblePath, fin, "cancelAgreement", {
    agreement_id: reversible.id, application_id: reversibleSale.app.id, reason: "Cancelamento sintético de homologação", confirm: "yes",
  });
  const restored = (await rows(`installments?id=eq.${originalPart.id}&select=status,agreement_id`))[0];
  check("boleto encerrado no Asaas antes de restaurar a parcela original", reversed.redirect.includes("acordo=cancelado") &&
    restored?.agreement_id === null && restored.status !== "cancelled" && await cancelledAtProvider(reversibleCharge));

  group("Estorno no Asaas e registro na conciliação");
  const refundSale = await makeSale(0, 3, 21000, day(20));
  if (!refundSale?.saleId || (await acceptSale(refundSale)).data?.result !== "accepted") throw new Error("Venda de estorno sem aceite no sandbox.");
  const refundPart = await installment(refundSale);
  const pixForRefund = await customerPost("/api/cliente/pix", { sale_id: refundSale.saleId, number: 1 });
  const refundCharge = await charge(`installment:${refundPart.id}`);
  if (!check("Pix individual para estorno emitido", pixForRefund.status === 200 && Boolean(refundCharge), `HTTP ${pixForRefund.status}`)) {
    throw new Error("Pix de estorno não emitido.");
  }
  const refundPaymentError = await confirmRemote(refundCharge);
  check("sandbox confirma o Pix antes do estorno", !refundPaymentError, refundPaymentError);
  const installedStatus = async () => (await rows(`installments?id=eq.${refundPart.id}&select=status`))[0]?.status;
  if (!await waitFor("baixa do Pix do estorno", async () => await installedStatus() === "paid")) throw new Error("Pagamento anterior ao estorno não baixado.");
  const refund = await asaas("POST", `/payments/${refundCharge.remote_id}/refund`, { description: "Estorno sintético de homologação" });
  if (!check("Asaas recebe a solicitação de estorno", refund.ok, `HTTP ${refund.status}`)) throw new Error("Asaas sandbox recusou o estorno.");
  const refundPayment = await asaas("GET", `/payments/${refundCharge.remote_id}`);
  const awaitingAuthorization = refundPayment.data?.refunds?.some((item) => item.status === "AWAITING_CRITICAL_ACTION_AUTHORIZATION");
  if (awaitingAuthorization) {
    check("Asaas autoriza a ação crítica para o estorno", false, "AWAITING_CRITICAL_ACTION_AUTHORIZATION");
    check("a baixa original é preservada enquanto aguarda autorização", await installedStatus() === "paid");
  } else {
    if (refundPayment.data?.status !== "REFUNDED") {
      const doneRefund = await asaas("POST", `/sandbox/payment/${refundCharge.remote_id}/refund/confirm`, {});
      check("Asaas sandbox confirma o estorno pendente", doneRefund.ok && doneRefund.data?.status === "REFUNDED", `HTTP ${doneRefund.status}`);
    }
    const refundedEvent = await waitFor("webhook de estorno", async () =>
      (await rows(`provider_webhook_events?charge_id=eq.asaas:sandbox:${refundCharge.remote_id}&outcome=eq.asaas:PAYMENT_REFUNDED&select=asaas_refunded_cents`))[0], 60);
    check("estorno chegou à conciliação sem apagar a baixa original",
      Number(refundedEvent?.asaas_refunded_cents) === Number(refundCharge.amount_cents) && await installedStatus() === "paid");
  }

  // Advance model (docs/superpowers/plans/2026-11-10-antecipacao.md): no payout per installment; one advance per sale.
  group("Antecipação à loja (contrato aceito → aprovação → Pix no sandbox)");
  check("parcelas e entrada pagas não geram repasse por parcela", (await rows(`store_payouts?store_id=eq.${storeId}&source=neq.advance&select=id`)).length === 0);
  const saleARow = (await rows(`sales?id=eq.${saleA.saleId}&select=sale_amount_cents,commission_cents`))[0];
  const evidence = (await rows(`sale_contracts?sale_id=eq.${saleA.saleId}&select=accepted_pdf_sha256,accepted_channel,accepted_at`))[0];
  check("hash do PDF aceito persistido", /^[0-9a-f]{64}$/.test(evidence?.accepted_pdf_sha256 ?? "") && evidence.accepted_channel === "portal_link");
  const advance = await waitFor("antecipação", async () => (await rows(`store_payouts?sale_id=eq.${saleA.saleId}&source=eq.advance&select=id,status,amount_cents,gross_cents,commission_cents,eligible_at`))[0] ?? null, 20);
  check("antecipação criada aguardando aprovação", advance?.status === "awaiting_approval", JSON.stringify(advance));
  check("valor = venda − comissão (5%)", advance && saleARow && Number(advance.amount_cents) === Number(saleARow.sale_amount_cents) - Number(saleARow.commission_cents) && Number(saleARow.commission_cents) === Math.round(Number(saleARow.sale_amount_cents) * 0.05), `${advance?.amount_cents} de ${saleARow?.sale_amount_cents}`);
  const cronBefore = await fetch(`${ADMIN_HOST}/api/cron/repasses`, { method: "POST", headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  check("envio automático não paga antecipação sem aprovação", cronBefore.ok && (await operations(storeId)).every((op) => op.kind !== "transfer"));
  if (advance) {
    const freshFinance = await makeOperator("repasse", "finance");
    const approve = await action(ADMIN_HOST, "/operador/repasses", freshFinance.session, "approveStoreAdvance", { payout_id: advance.id });
    check("financeiro aprova a antecipação", approve.redirect.includes("antecipacao=aprovada"), `${approve.status} ${approve.redirect}`);
  }
  if (advance && evidence?.accepted_at) {
    check("antecipação aguarda pelo menos 24 horas do aceite", Date.parse(advance.eligible_at) >= Date.parse(evidence.accepted_at) + 86400000);
    const beforeRelease = await fetch(`${ADMIN_HOST}/api/cron/repasses`, { method: "POST", headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
    check("antecipação aprovada permanece bloqueada antes do prazo", beforeRelease.ok && (await operations(storeId)).every(op => op.kind !== "transfer"));
    const release = await service("PATCH", `/rest/v1/store_payouts?id=eq.${advance.id}&store_id=eq.${storeId}&status=eq.pending`,
      { eligible_at: new Date(Date.now() - 1000).toISOString() }, { Prefer: "return=representation" });
    check("prazo antecipado somente no registro sintético de sandbox", release.ok && release.data?.length === 1);
  }
  const cron = await fetch(`${ADMIN_HOST}/api/cron/repasses`, { method: "POST", headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  check("rotina de envio executada", cron.ok, `HTTP ${cron.status} ${(await cron.text()).slice(0, 160)}`);
  const transfers = await waitFor("transferência", async () => { const list = (await operations(storeId)).filter((op) => op.kind === "transfer"); return list.length ? list : null; }, 40);
  check("Pix da antecipação criado no sandbox", Boolean(transfers?.length) && transfers.every((op) => op.remote_id), transfers ? transfers.map((op) => op.state).join(",") : "nenhuma");
  const done = await waitFor("antecipação paga", async () => (await rows(`store_payouts?sale_id=eq.${saleA.saleId}&source=eq.advance&select=status`))[0]?.status === "completed", 150);
  const finalAdvance = (await rows(`store_payouts?sale_id=eq.${saleA.saleId}&source=eq.advance&select=status,last_error_code`))[0];
  note(`antecipação: ${JSON.stringify(finalAdvance)}`);
  check("antecipação concluída pelo webhook da transferência", Boolean(done), "o sandbox pode deixar a transferência pendente de autorização");
} catch (error) {
  check("execução sem exceção", false, String(error?.stack ?? error).slice(0, 400));
} finally {
  if (storeId) {
    const retired = await service("PATCH", `/rest/v1/stores?id=eq.${storeId}`, { active: false }, { Prefer: "return=minimal" });
    if (retired.ok) note("loja sintética desativada; registros financeiros sandbox preservados");
    else check("desativar a loja sintética", false, `HTTP ${retired.status}`);
  }
  for (const id of qaUserIds) {
    const disabled = await service("PATCH", `/rest/v1/user_memberships?user_id=eq.${id}`, { active: false }, { Prefer: "return=minimal" });
    if (!disabled.ok) check("encerrar acesso do usuário sintético", false, `HTTP ${disabled.status}`);
  }
  console.log(results.join("\n"));
  const total = results.filter((line) => /^(OK|FAIL)/.test(line)).length;
  console.log(`${total - failures}/${total} ok`);
  if (failures) process.exitCode = 1;
}
