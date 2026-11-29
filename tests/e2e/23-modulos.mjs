// Merged menu modules: related pages share one menu entry and a tab bar; every old URL still opens.
// QA data only (loja-teste-qa-*, qa-*@example.com), removed by cleanup.sql.
import { randomBytes } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
async function makeUser(label, membership) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  await service("POST", "/rest/v1/user_memberships", { user_id: c.data.id, active: true, ...membership }, { Prefer: "return=minimal" });
  const { data: session } = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return ["operator", "store_admin"].includes(membership.role) ? enrollQaMfa(call, session) : session;
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
// Count badges sit in Suspense boundaries. A late one streams as <template id="B:n"> plus a hidden <div id="S:m">
// that $RC("B:n","S:m") moves in the browser; put it in place, then drop the markers (<!--$-->) between label and badge.
const inlineStreamed = (html) => {
  const segments = new Map([...html.matchAll(/<div hidden id="(S:[^"]+)">([\s\S]*?)<\/div>/g)].map((match) => [match[1], match[2]]));
  const pairs = new Map([...html.matchAll(/\$RC\("(B:[^"]+)","(S:[^"]+)"\)/g)].map((match) => [match[1], match[2]]));
  return html.replace(/<template id="(B:[^"]+)"><\/template>/g, (all, id) => segments.get(pairs.get(id)) ?? all).replace(/<!--\/?\$\??-->/g, "");
};
const page = async (host, path, s) => inlineStreamed(await (await fetch(`${host}${path}`, { headers: { cookie: cookie(s) } })).text());
const tabBar = (html) => html.match(/<nav class="module-tabs"[\s\S]*?<\/nav>/)?.[0] ?? "";
const sidebar = (html) => html.match(/<nav class="sidebar-nav"[\s\S]*?<\/nav>/)?.[0] ?? "";

console.log("\n## Módulos do menu");
try {
  const op = await makeUser("mod-op", { role: "operator", operator_role: "admin" });
  const analyst = await makeUser("mod-an", { role: "operator", operator_role: "analyst" });
  const store = (await service("POST", "/rest/v1/stores", { name: `Loja Teste QA ${tag}`, slug: `loja-teste-qa-mod-${tag}` }, { Prefer: "return=representation" })).data[0];
  const sa = await makeUser("mod-sa", { role: "store_admin", store_id: store.id });

  // Operator: each merged page shows its module's tabs, the current one marked.
  for (const [path, tabs, currentHref] of [
    ["/operador/vencidas", ["/operador/cobranca-hoje", "/operador/vencidas", "/operador/cobrancas", "/operador/entregas"], "/operador/vencidas"],
    ["/operador/cobrancas/lembretes", ["/operador/cobrancas"], "/operador/cobrancas/lembretes"],
    ["/operador/fechamento", ["/operador/conciliacao", "/operador/financeiro", "/operador/repasses", "/operador/movimentacoes"], "/operador/fechamento"],
    ["/operador/safra", ["/operador/painel", "/operador/indicadores", "/operador/relatorios", "/operador/relatorios/montar"], "/operador/safra"],
    ["/operador/contratos", ["/operador/vendas"], "/operador/contratos"],
    ["/operador/seguranca", ["/operador/auditoria"], "/operador/seguranca"],
  ]) {
    const bar = tabBar(await page(ADMIN_HOST, path, op));
    check(`${path}: abas do módulo`, tabs.every((href) => bar.includes(`href="${href}"`)) && bar.includes(`aria-current="page" href="${currentHref}"`), bar.slice(0, 300));
  }
  const opMenu = sidebar(await page(ADMIN_HOST, "/operador/fila", op));
  check("menu do operador sem itens duplicados", !opMenu.includes('href="/operador/analise"') && !opMenu.includes('href="/operador/vencidas"') && !opMenu.includes('href="/operador/indicadores"') && opMenu.includes("Cobrança"));
  check("menu do operador mais curto", (opMenu.match(/class="rail-button"/g) ?? []).length <= 26, String((opMenu.match(/class="rail-button"/g) ?? []).length));
  // Analyst: admin-only tabs hidden, module still reachable.
  const anMenu = sidebar(await page(ADMIN_HOST, "/operador/fila", analyst));
  check("analista entra no painel", anMenu.includes(`href="/operador/fila"`));
  const anBar = tabBar(await page(ADMIN_HOST, "/operador/entregas", analyst));
  check("analista não vê abas de admin", !anBar.includes('href="/operador/whatsapp"') && !anBar.includes('href="/operador/mensagens"'));
  check("analista vê feriados no menu", anMenu.includes('href="/operador/configuracoes/feriados"'));

  // Store.
  for (const [path, tabs] of [
    ["/loja/recompra", ["/loja/clientes"]],
    ["/loja/repasses", ["/loja/financeiro", "/loja/caixa", "/loja/mensalidade"]],
    ["/loja/comunicados", ["/loja/notificacoes"]],
  ]) {
    const bar = tabBar(await page(STORE_HOST, path, sa));
    check(`${path}: abas do módulo`, tabs.every((href) => bar.includes(`href="${href}"`)) && bar.includes(`aria-current="page" href="${path}"`), bar.slice(0, 300));
  }
  const storeMenu = sidebar(await page(STORE_HOST, "/loja", sa));
  // Modules fold their pages under one entry; every page shows up once in the menu.
  const primaryStoreMenu = storeMenu.replace(/<details class="sidebar-more-tools"[\s\S]*?<\/details>/, "").replace(/<div class="sidebar-tool-row">[\s\S]*?<\/div>/g, "");
  const storeHrefs = [...primaryStoreMenu.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  const repeated = storeHrefs.filter((href, index) => storeHrefs.indexOf(href) !== index);
  check("menu da loja sem itens duplicados", storeHrefs.length > 0 && repeated.length === 0 && storeHrefs.includes("/loja/financeiro") && !storeHrefs.some((href) => ["/loja/repasses", "/loja/ajuda", "/loja/mural", "/loja/desempenho"].includes(href)), repeated.join(", "));
  const help = await page(STORE_HOST, "/loja/ajuda?tela=%2Floja%2Frepasses", sa);
  check("central oferece o guia da tela e acesso ao treinamento e suporte", ["/loja/tutorial/recebimentos", "/loja/treinamento", "/loja/suporte"].every((href) => help.includes(`href="${href}"`)));
  for (const [href, heading] of [["/loja/mural", "Mural da equipe"], ["/loja/desempenho", "Meta da loja"]]) {
    const html = await page(STORE_HOST, href, sa);
    check(`${href}: continua acessível por endereço direto`, html.includes(heading) && !tabBar(html));
  }
  check("solicitação nova sem abas", !tabBar(await page(STORE_HOST, "/loja/solicitacoes/nova", sa)));

  // Pending counts on the menu and the tabs; visible date labels.
  await service("POST", "/rest/v1/pre_applications", [1, 2].map((i) => ({ store_id: store.id, full_name: `Cliente QA ${i}`, cpf: `0000000000${i}`, phone: "11999999999", consent_at: new Date().toISOString() })), { Prefer: "return=minimal" });
  const formsPage = await page(STORE_HOST, "/loja/fichas", sa);
  check("Fichas online tem entrada própria no menu", /<a(?=[^>]*href="\/loja\/fichas")(?=[^>]*aria-current="page")[^>]*>[\s\S]*?Fichas online<\/span><span class="nav-count"[^>]*>2</.test(sidebar(formsPage)));
  check("Fichas online abre sem as abas de Solicitações", !tabBar(formsPage));
  check("datas com rótulo visível", (await page(STORE_HOST, "/loja/solicitacoes", sa)).includes('Criada a partir de<input id="store-from"'));
  check("operador vê contadores sem erro", !(await page(ADMIN_HOST, "/operador/caixa", op)).includes("Não foi possível carregar esta tela"));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
