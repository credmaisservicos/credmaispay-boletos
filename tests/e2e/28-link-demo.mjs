// Demo link: a signed link opens the store panel with fictitious, read-only data in that browser only.
// No QA data is created except one operator (cleanup.sql).
import { createHmac, randomBytes } from "node:crypto";
import { enrollQaOperatorMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const ADMIN_HOST = `https://${process.env.ADMIN_HOST}`, STORE_HOST = `https://${process.env.STORE_HOST}`;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
// Staging serves both panels on one host; the cross-host checks only make sense with separate hosts (production).
const singleHost = process.env.STORE_HOST === process.env.ADMIN_HOST;
const skip = (n) => results.push(`SKIP ${n} (single host)`);
if (!process.env.DEMO_LINK_SECRET) throw new Error("Configure DEMO_LINK_SECRET in the isolated demo test environment");
const key = createHmac("sha256", process.env.DEMO_LINK_SECRET).update("credmaispay-demo-link-v1").digest();
const token = (expires) => `${expires}.${createHmac("sha256", key).update(String(expires)).digest("base64url")}`;
const now = Math.floor(Date.now() / 1000);
const open = (link) => fetch(`${STORE_HOST}/previa?link=${encodeURIComponent(link)}`, { redirect: "manual" });
const jar = (response) => response.headers.getSetCookie().map((c) => c.split(";")[0]).filter((c) => !c.endsWith("=")).join("; ");

console.log("\n## Link de demonstração");
try {
  const valid = await open(token(now + 3600));
  const cookies = jar(valid);
  check("link válido abre o painel da loja", [302, 307, 308].includes(valid.status) && valid.headers.get("location")?.endsWith("/loja") && cookies.includes("cmp_demo_pass="), `${valid.status} ${valid.headers.get("location")}`);
  const store = (await (await fetch(`${STORE_HOST}/loja`, { headers: { cookie: cookies }, redirect: "manual" })).text()).replace(/<!-- -->/g, "");
  check("painel mostra dados fictícios e a faixa de demonstração", store.includes("Loja Demonstração") && store.includes("Sair da demonstração"), store.slice(0, 200));
  const write = await fetch(`${STORE_HOST}/loja`, { method: "POST", headers: { cookie: cookies }, redirect: "manual" });
  check("demonstração não grava nada", write.status === 403, String(write.status));
  check("link expirado é recusado", (await open(token(now - 10))).status === 410);
  check("link adulterado é recusado", (await open(`${now + 3600}.${"A".repeat(43)}`)).status === 410);
  check("link sem formato é recusado", (await open("qualquer")).status === 410);
  const forged = cookies.replace("cmp_preview_role=store_admin", "cmp_preview_role=operator");
  const operatorTry = await fetch(`${ADMIN_HOST}/operador/fila`, { headers: { cookie: forged }, redirect: "manual" });
  // With the public demo flag on, the fictitious operator panel is open to everyone on purpose.
  if (process.env.ENABLE_PRODUCTION_DEMO_PREVIEW !== "true") check("link não abre o painel do operador", operatorTry.status !== 200 || !(await operatorTry.text()).includes("Sair da demonstração"));
  const fromOperatorUrl = await fetch(`${ADMIN_HOST}/operador/demonstracao?link=${encodeURIComponent(token(now + 3600))}&dias=1`, { redirect: "manual" });
  if (singleHost) skip("endereço da tela do dono sem login leva à demonstração");
  else check("endereço da tela do dono sem login leva à demonstração", (fromOperatorUrl.headers.get("location") ?? "").startsWith(`${STORE_HOST}/previa?link=`), `${fromOperatorUrl.status} ${fromOperatorUrl.headers.get("location")}`);
  const exit = await fetch(`${STORE_HOST}/previa?sair=1`, { headers: { cookie: cookies }, redirect: "manual" });
  check("sair da demonstração apaga o acesso", exit.headers.getSetCookie().some((c) => c.startsWith("cmp_demo_pass=;")));

  // Operator page.
  const email = `qa-demo-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const call = (method, path, body, auth = SECRET) => fetch(`${URL_}${path}`, { method, headers: { apikey: auth === SECRET ? SECRET : ANON, Authorization: `Bearer ${auth}`, "Content-Type": "application/json", Prefer: "return=representation" }, body: JSON.stringify(body) }).then((r) => r.json());
  const user = await call("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  await call("POST", "/rest/v1/user_memberships", { user_id: user.id, role: "operator", operator_role: "analyst", active: true });
  const loginSession = await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }).then((r) => r.json());
  const session = await enrollQaOperatorMfa((method,path,{body,token}) => call(method,path,body,token), loginSession);
  const name = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`;
  const value = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
  const authCookie = value.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${name}=${x}` : `${name}.${i}=${x}`).join("; ");
  const t = token(now + 86400 * 3);
  const opPage = (await (await fetch(`${ADMIN_HOST}/operador/demonstracao?link=${t}&dias=3`, { headers: { cookie: authCookie } })).text()).replace(/<!-- -->/g, "");
  if (singleHost) skip("operador gera e vê o link para enviar");
  else check("operador gera e vê o link para enviar", opPage.includes("Válido por 3 dias") && opPage.includes(`${STORE_HOST}/previa?link=${t}`) && opPage.includes("Enviar no WhatsApp"), opPage.slice(0, 200));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
const counted = results.filter((line) => !line.startsWith("SKIP")).length;
console.log(results.join("\n")); console.log(`\n${counted - failures}/${counted} ok`);
