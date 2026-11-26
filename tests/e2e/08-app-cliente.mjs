// Customer app (/cliente): code login (hash generated here, no message is sent), session, overview,
// pages behind the cookie, request validation and logout. Uses a QA customer created here (tests/e2e/_qa-customer.mjs).
import { createHash, createHmac, randomBytes } from "node:crypto";
import { createQaCustomer } from "./_qa-customer.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE = `https://${process.env.STORE_HOST}`;
let CPF = null;
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
const call = async (key, name, body) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { ok: r.ok, status: r.status, data };
};
const hash = (code) => createHmac("sha256", process.env.CRON_SECRET ?? SECRET ?? "").update(`cliente:${CPF}:${code}`).digest("hex");
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

console.log("\n## App do cliente");
const startedAt = new Date().toISOString();
try {
  for (const path of ["/cliente", "/cliente/manifest.webmanifest"]) {
    const r = await fetch(`${STORE}${path}`, { redirect: "manual" });
    check(`${path} responde`, r.status === 200, `HTTP ${r.status}`);
  }
  const noSession = await fetch(`${STORE}/cliente/inicio`, { redirect: "manual" });
  check("/cliente/inicio sem sessão volta ao login", [302, 303, 307, 308].includes(noSession.status) || (noSession.status === 200 && /http-equiv="refresh"/.test(await noSession.text())), `HTTP ${noSession.status}`);
  check("anon não inicia login", !(await call(ANON, "start_customer_login", { p_cpf: "52998224725", p_code_hash: hash("000000") })).ok);
  check("visão geral com token falso é vazia", (await call(ANON, "customer_overview", { p_token: "x".repeat(43) })).data === null);

  CPF = (await createQaCustomer("08")).cpf;
  const contacts = await call(SECRET, "customer_login_contacts", { p_cpf: CPF });
  if (!contacts.ok || !Array.isArray(contacts.data) || contacts.data.length === 0) {
    check("cliente QA encontrado", false, "sem contatos para o CPF do cliente QA");
  } else {
    const code = String(100000 + (randomBytes(3).readUIntBE(0, 3) % 900000));
    check("código registrado", (await call(SECRET, "start_customer_login", { p_cpf: CPF, p_code_hash: hash(code) })).data === "ok");
    const token = randomBytes(32).toString("base64url");
    check("código errado recusado", (await call(SECRET, "verify_customer_login", { p_cpf: CPF, p_code_hash: hash("999999") === hash(code) ? hash("888888") : hash("999999"), p_token_hash: sha256(token), p_user_agent: "qa" })).data === "wrong_code");
    check("código certo abre sessão", (await call(SECRET, "verify_customer_login", { p_cpf: CPF, p_code_hash: hash(code), p_token_hash: sha256(token), p_user_agent: "qa" })).data === "ok");
    const overview = (await call(ANON, "customer_overview", { p_token: token })).data;
    check("visão geral traz as compras", overview && Array.isArray(overview.purchases) && overview.purchases.length > 0);
    check("pedido com assunto inválido recusado", (await call(ANON, "customer_create_request", { p_token: token, p_kind: "invalido", p_sale_id: null, p_message: "teste" })).data === "invalid");
    const cookie = `__Host-cmp_cliente=${token}`;
    for (const [path, text] of [["/cliente/inicio", "Resumo do mês"], ["/cliente/compras", "Compras"], ["/cliente/pagamentos", "Total pago"], ["/cliente/atendimento", "Novo pedido"]]) {
      const r = await fetch(`${STORE}${path}`, { headers: { cookie }, redirect: "manual" });
      const body = r.status === 200 ? await r.text() : "";
      check(`${path} com sessão`, r.status === 200 && body.includes(text), `HTTP ${r.status}`);
    }
    const saleId = overview?.purchases?.[0]?.sale_id;
    if (saleId) {
      const r = await fetch(`${STORE}/cliente/compras/${saleId}`, { headers: { cookie }, redirect: "manual" });
      check("detalhe da compra com sessão", r.status === 200, `HTTP ${r.status}`);
      const pdf = await fetch(`${STORE}/api/cliente/contrato/${saleId}`, { headers: { cookie }, redirect: "manual" });
      check("PDF do contrato pelo app", pdf.status === 200 && (pdf.headers.get("content-type") ?? "").includes("pdf"), `HTTP ${pdf.status}`);
    }
    const otherPdf = await fetch(`${STORE}/api/cliente/contrato/00000000-0000-0000-0000-000000000000`, { headers: { cookie }, redirect: "manual" });
    check("contrato de outra compra negado", otherPdf.status >= 400, `HTTP ${otherPdf.status}`);
    await call(ANON, "customer_logout", { p_token: token });
    check("sessão encerrada no sair", (await call(ANON, "customer_overview", { p_token: token })).data === null);
  }
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
// Remove the login codes this test created (cleanup.sql removes the rest of the QA customer).
if (CPF) await fetch(`${URL_}/rest/v1/customer_login_codes?cpf=eq.${CPF}&created_at=gte.${encodeURIComponent(startedAt)}`, { method: "DELETE", headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}` } }).catch(() => null);
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
