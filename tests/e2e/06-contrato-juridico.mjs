// Full regression in production with QA data only (stores loja-teste-qa-*, users qa-*@example.com).
import { randomUUID, randomBytes } from "node:crypto";
import { formatCnpj, freshCnpj, freshCpf } from "./_ids.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
// Fresh documents per run (tests/e2e/_ids.mjs): fixed numbers collide with earlier runs and real stores.
const QA_CPF = freshCpf(), QA_CNPJ = freshCnpj();
const results = []; let failures = 0; let section = "";
const group = (name) => { section = name; results.push(`\n## ${name}`); };
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
const day = (o = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + o * 86400000));
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const raw = body instanceof Uint8Array;
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
const get = (s, p) => call("GET", `/rest/v1/${p}`, { token: s.access_token });
async function makeUser(label) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  const l = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: l.data };
}
async function makeOperator(label, role) {
  const u = await makeUser(label);
  await service("POST", "/rest/v1/user_memberships", { user_id: u.id, role: "operator", operator_role: role, active: true }, { Prefer: "return=minimal" });
  u.session = await enrollQaMfa(call, u.session);
  return u;
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
async function page(host, path, s) {
  const r = await fetch(`${host}${path}`, { headers: s ? { cookie: cookie(s) } : {} });
  const text = (await r.text()).replace(/<!-- -->/g, "").replace(/ /g, " ").replace(/ /g, " ");
  return { status: r.status, text, headers: r.headers, broken: text.includes("Não foi possível carregar esta tela"), redirected: r.redirected || /http-equiv="refresh"/.test(text) };
}
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const months = [1, 2, 3].map((b) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - b); return d.toISOString().slice(0, 8) + "01"; });
const empty = (r) => r.ok && Array.isArray(r.data) && r.data.length === 0;

try {
  group("Contrato do cliente (minuta jurídica)");
  const admin = await makeOperator("admin", "admin"); const A = admin.session;
  const storeId = (await rpc(A, "register_store", { p_data: { name: `Loja Teste QA ${tag}`, slug: `loja-teste-qa-${tag}`, person_type: "pj", cnpj: QA_CNPJ, legal_name: "Loja Teste QA Ltda", segment: "otica", responsible_name: "Maria QA", responsible_cpf: QA_CPF, responsible_phone: "11988887777", phone: "1133334444", email: "loja@teste.invalid", postal_code: "01001000", address_line: "Praça da Sé", address_number: "1", neighborhood: "Sé", city: "São Paulo", state: "SP" } })).data;
  const st = await makeUser("loja-admin");
  await rpc(A, "assign_store_membership", { p_user_id: st.id, p_store_id: storeId, p_role: "store_admin" });
  st.session = await enrollQaMfa(call, st.session);
  const S = st.session;
  check("modelo jurídico salvo", (await rpc(A, "save_contract_template", { p_body: "QA MODELO JURÍDICO — CONTRATO DE COMPRA A PRAZO \u2014 Protocolo {{protocolo}} \u2014 {{data}}\n\nLOJA (vendedora e credora): {{loja}}, {{documento_loja}}, {{endereco_loja}}.\nCLIENTE: {{cliente}}, CPF {{cpf}}, {{endereco_cliente}}.\nADMINISTRADORA: {{credora}}, {{documento_credora}}, atendimento {{contato_credora}}. Recebe e cobra as parcelas em nome da LOJA.\n\n1. COMPRA. O CLIENTE comprou da LOJA \"{{produto}}\". Entrega, garantia e troca s\u00e3o responsabilidade da LOJA.\n\n2. VALORES\nPre\u00e7o \u00e0 vista: {{valor_venda}}\nEntrada: {{entrada}}\nValor parcelado: {{valor_financiado}}\nAcr\u00e9scimo do parcelamento: {{acrescimo_total}}\nTaxa efetiva: {{taxa_mensal}} ao m\u00eas ({{taxa_anual}} ao ano). N\u00e3o h\u00e1 outras tarifas.\nParcelas: {{parcelas}} {{frequencia}}(is), total de {{total_parcelas}}\nTotal a prazo (entrada + parcelas): {{total_a_prazo}}\nVencimentos: {{vencimentos}}\n\n3. PAGAMENTO. Por boleto ou Pix enviados no link pessoal do CLIENTE. Pagar \u00e0 ADMINISTRADORA quita a parcela. Se o boleto n\u00e3o chegar, pe\u00e7a antes do vencimento.\n\n4. ATRASO. Multa de {{multa}} e juros de {{juros}}, proporcionais aos dias. Ap\u00f3s 30 dias de atraso, as parcelas seguintes podem ser cobradas de uma vez (com desconto do acr\u00e9scimo) e o nome pode ser inclu\u00eddo no SPC/Serasa, com aviso pr\u00e9vio. A cobran\u00e7a ser\u00e1 feita sem constrangimento.\n\n5. ANTECIPA\u00c7\u00c3O. O CLIENTE pode adiantar parcelas ou quitar tudo com desconto proporcional do acr\u00e9scimo.\n\n6. DESIST\u00caNCIA. Compra feita fora da loja (internet, telefone ou em casa) pode ser desfeita em at\u00e9 7 dias.\n\n7. CONTATO E DADOS. O CLIENTE autoriza lembretes e avisos por WhatsApp, SMS, e-mail e telefone. Seus dados s\u00e3o usados s\u00f3 para an\u00e1lise, formaliza\u00e7\u00e3o e cobran\u00e7a desta compra, conforme a Pol\u00edtica de Privacidade (LGPD).\n\n8. ACEITE. Aceito pelo link pessoal com o nome completo. Ficam registrados data, hora, IP e o c\u00f3digo do texto, que valem como assinatura eletr\u00f4nica. O CLIENTE pode baixar este contrato em PDF no link. Foro do domic\u00edlio do CLIENTE." })).ok);
  const up = async (appId, type, month) => { const path = `${storeId}/${appId}/${randomUUID()}.png`; const r = await call("POST", `/storage/v1/object/application-documents/${path}`, { token: S.access_token, body: png, headers: { "Content-Type": "image/png" } }); if (!r.ok) throw new Error(`upload ${r.status} ${JSON.stringify(r.data)}`); return { document_type: type, file_name: `${type}.png`, mime_type: "image/png", file_size_bytes: png.length, object_path: path, statement_month: month }; };
  // One upload at a time: the retention guard refuses concurrent uploads for the same CPF (40001); the app uploads in sequence too.
  const upStatements = async (appId) => { const list = []; for (const month of months) list.push(await up(appId, "bank_statement", month)); return list; };
  const customer = (await call("POST", "/rest/v1/customers", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: st.id, full_name: "Joana da Silva QA", cpf: QA_CPF, birth_date: "1990-05-10", phone: "11999990000", email: `qa-${QA_CPF}@teste.invalid`, postal_code: "01001000", address_line: "Praça da Sé", address_number: "1", neighborhood: "Sé", city: "São Paulo", state: "SP" } })).data[0];
  const app = (await call("POST", "/rest/v1/applications", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: st.id, customer_id: customer.id, request_key: randomUUID(), proposed_sale_amount_cents: 100000, proposed_entry_cents: 10000, proposed_installment_count: 6, proposed_installment_cents: 16000, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() } })).data[0];
  await rpc(S, "submit_application", { p_application_id: app.id, p_documents: [await up(app.id, "identity", null), await up(app.id, "address", null), ...(await upStatements(app.id)), await up(app.id, "payslip", null)] });
  await rpc(A, "start_application_review", { p_application_id: app.id });
  await rpc(A, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 100000, p_approved_entry_cents: 10000, p_approved_installment_count: 6, p_approved_addon_rate_bps: 100, p_valid_until: day(7) });
  const saleId = (await rpc(S, "complete_sale", { p_application_id: app.id, p_first_due_on: day(30) })).data;
  const contract = (await rpc(S, "read_audited_sale_contract", { p_sale_id: saleId })).data?.[0]?.body ?? "";
  check("nenhum campo sem preencher", contract.length > 1000 && !contract.includes("{{"), contract.match(/\{\{\w+\}\}/)?.[0] ?? "");
  check("informa valor financiado, acréscimo e total a prazo", contract.includes("Valor parcelado: R$ 900,00") && contract.includes("Total a prazo (entrada + parcelas): R$"));
  check("informa taxa efetiva mensal e anual", /Taxa efetiva: \d+,\d{2}% ao mês \(\d+,\d{2}% ao ano\)/.test(contract), contract.match(/Taxa efetiva:[^\n]*/)?.[0] ?? "");
  check("identifica loja com CNPJ e endereço", contract.includes(`CNPJ ${formatCnpj(QA_CNPJ)}`) && contract.includes("Praça da Sé"));
  check("identifica cliente com endereço", contract.includes("CEP 01001-000"));
  console.log("\n" + (contract.match(/2\. VALORES[\s\S]*?3\. PAGAMENTO/)?.[0] ?? ""));
} catch (error) {
  check(`execução (${section})`, false, error instanceof Error ? error.stack?.slice(0, 300) : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length - failures}/${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length} ok`);
