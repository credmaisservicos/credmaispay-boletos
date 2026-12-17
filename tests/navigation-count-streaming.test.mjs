import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import React from "react";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const nativeRequire = createRequire(import.meta.url);

test("the shared shell passes navigation across a server boundary", () => {
  const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const shell = read("components/app-shell.tsx");
  const client = read("components/shell/app-shell-client.tsx");
  assert.match(shell, /import "server-only"[\s\S]*<AppShellClient/);
  assert.doesNotMatch(client, /@\/lib\/(store|operator)\/navigation|@\/app\/cliente\/install-app|store-tour/);
  assert.match(read("app/operador/layout.tsx"), /<AdminShell groups=\{groups\}/);
});

function loadComponent(relative, pathname = "/loja") {
  const file = new URL(`../src/${relative}`, import.meta.url);
  const source = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const output = { exports: {} };
  const localRequire = (name) => {
    if (name === "server-only") return {};
    if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children), __esModule: true };
    if (name === "next/image") return { default: (props) => React.createElement("img", { ...props, priority: undefined }), __esModule: true };
    if (name === "next/navigation") return { usePathname: () => pathname, useRouter: () => ({ push() {} }) };
    if (name === "@/lib/store/permissions" || (name === "./permissions" && relative === "lib/store/navigation.ts")) return loadComponent("lib/store/permissions.ts");
    if (name === "@/lib/store/navigation") return loadComponent("lib/store/navigation.ts");
    if (name === "@/lib/operator/permissions") return loadComponent("lib/operator/permissions.ts");
    if (name === "./permissions" && relative === "lib/operator/navigation.ts") return loadComponent("lib/operator/permissions.ts");
    if (name === "@/lib/operator/navigation") return loadComponent("lib/operator/navigation.ts");
    if (name === "@/lib/ui/navigation-preferences.mjs") return nativeRequire("../src/lib/ui/navigation-preferences.mjs");
    if (name === "@/app/actions/auth") return { signOut: "/sair" };
    if (name === "@/components/shell/app-shell-client") return loadComponent("components/shell/app-shell-client.tsx", pathname);
    if (name === "@/components/chronicle/settings") return loadComponent("components/chronicle/settings.tsx", pathname);
    if (name === "./page-header" && relative === "components/chronicle/settings.tsx") return loadComponent("components/chronicle/page-header.tsx", pathname);
    if (name === "@/components/shell/navigation-count") return loadComponent("components/shell/navigation-count.tsx");
    if (name.startsWith("@/")) return new Proxy({}, { get: () => () => null });
    return nativeRequire(name);
  };
  new Function("require", "module", "exports", source)(localRequire, output, output.exports);
  return output.exports;
}

test("the server shell only renders the active panel's tools and icons", () => {
  const { AppShell } = loadComponent("components/app-shell.tsx", "/operador/conciliacao");
  const slots = { operatorTools: React.createElement("span", null, "Ferramentas do operador"), unitSwitcher: React.createElement("span", null, "Trocar unidade"), storeTour: React.createElement("span", null, "Tour da loja") };
  const operator = renderToStaticMarkup(React.createElement(AppShell, { ...slots, area: "operator", operatorRole: "finance" }));
  assert.match(operator, />Ferramentas do operador</);
  assert.doesNotMatch(operator, /Trocar unidade|Tour da loja/);
  assert.match(operator, /class="rail-button"[^>]*>\s*<svg[^>]* width="16"/);
  assert.match(operator, /class="tab-icon"[^>]*>\s*<svg[^>]* width="20"/);
  const store = renderToStaticMarkup(React.createElement(AppShell, { ...slots, area: "store", role: "store_admin", networkAdmin: true }));
  assert.match(store, /href="\/unidades\/equipe"/);
  assert.doesNotMatch(store, /href="\/unidades\/(pendencias|financeiro|resumo)"/, "inside a store the network keeps one entry");
  assert.match(store, /Trocar unidade[\s\S]*Tour da loja/);
  assert.doesNotMatch(store, /Ferramentas do operador/);
  const blocked = renderToStaticMarkup(React.createElement(AppShell, { ...slots, area: "store", role: "store_admin", blocked: true }));
  assert.match(blocked, /href="\/loja\/mensalidade"/);
  assert.doesNotMatch(blocked, /Tour da loja|href="\/loja\/solicitacoes/);
});

test("conteúdo da loja chega antes dos contadores e os indicadores aparecem quando disponíveis", async () => {
  const { AppShell } = loadComponent("components/app-shell.tsx");
  let finishCounts;
  const counts = new Promise((resolve) => { finishCounts = resolve; });
  const output = new PassThrough();
  let html = "";
  let contentReady;
  const firstContent = new Promise((resolve) => { contentReady = resolve; });
  output.on("data", (chunk) => { html += chunk.toString(); if (html.includes("CONTEUDO_PRINCIPAL")) contentReady(); });
  const completed = new Promise((resolve, reject) => { output.on("end", resolve); output.on("error", reject); });
  const stream = renderToPipeableStream(React.createElement(AppShell, {
    area: "store", role: "store_admin", counts,
  }, React.createElement("article", null, "CONTEUDO_PRINCIPAL")), {
    onShellReady() { stream.pipe(output); }, onError(error) { output.destroy(error); },
  });
  const abort = setTimeout(() => { stream.abort(); output.destroy(new Error("A página ficou bloqueada aguardando contadores")); }, 2000);
  try {
    await firstContent;
    finishCounts({ "/loja/solicitacoes": 4, "/loja/fichas": 3, "/loja/repasses": 120 });
    await completed;
    assert.equal(html.includes('aria-label="3 pendente(s)"'), true, "Fichas online mantém contador próprio");
    assert.equal(html.includes('aria-label="7 pendente(s)"'), false, "Os destinos não somam pendências");
    assert.equal(html.includes('aria-label="4 pendente(s)"'), true, "O destino deve manter seu próprio contador");
    assert.equal(html.includes("99+"), true, "Contadores grandes mantêm o limite visual");
  } finally { clearTimeout(abort); }
});

test("diretório da loja respeita o perfil da unidade e a situação de acesso", () => {
  const { storeNavigation } = loadComponent("lib/store/navigation.ts");
  const paths = (member, options) => storeNavigation(member, options).flatMap(group => group.items.flatMap(item => item.tabs.map(tab => tab.href)));
  const owner = { role: "store_admin" };
  const full = paths(owner, { multiUnit: true });
  assert.equal(new Set(full).size, full.length);
  assert.ok(full.includes("/loja/clientes/importar"));
  assert.ok(full.includes("/loja/produtos/importar"));
  for (const path of ["simulador", "consulta", "consultas", "consultas/recarga", "caixa", "equipe", "produtos/estoque", "etiquetas"]) assert.ok(full.includes(`/loja/${path}`));
  assert.ok(paths(owner).includes("/loja/equipe"));
  assert.deepEqual(paths(owner, { blocked: true }), ["/loja/mensalidade", "/loja/suporte"]);
  const cashier = paths({ role: "store_staff", staff_profile: "caixa" });
  for (const path of ["caixa", "consultas/recarga", "consultas/historico", "produtos"]) assert.ok(cashier.includes(`/loja/${path}`));
  for (const path of ["agenda", "simulador", "recompra", "consultas", "consulta", "produtos/estoque"]) assert.ok(!cashier.includes(`/loja/${path}`));
  const seller = paths({ role: "store_staff", staff_profile: "vendedor", staff_permissions: { consultas: false, produtos: false } });
  assert.ok(seller.includes("/loja/clientes/importar"));
  assert.ok(!seller.includes("/loja/produtos/importar"));
  for (const path of ["mensalidade", "consultas", "consultas/recarga", "etiquetas", "produtos/estoque"]) assert.ok(!seller.includes(`/loja/${path}`));
  assert.ok(seller.includes("/loja/consultas/historico"));
  const restrictedImporter = paths({ role: "store_staff", staff_profile: "vendedor", staff_permissions: { clientes_importar: false } });
  assert.ok(!restrictedImporter.includes("/loja/clientes/importar"));
});

test("consulta CPF e importação de clientes seguem as permissões de suas rotas", () => {
  const { storeNavigation } = loadComponent("lib/store/navigation.ts");
  const paths = staff_permissions => storeNavigation({ role: "store_staff", staff_profile: "vendedor", staff_permissions })
    .flatMap(group => group.items.flatMap(item => item.tabs.map(tab => tab.href)));

  const canConsult = paths({ clientes_ler: true, propostas_criar: true, propostas_ler: false });
  assert.ok(canConsult.includes("/loja/consulta"));
  const canOnlyRead = paths({ clientes_ler: true, propostas_criar: false, propostas_ler: true });
  assert.ok(!canOnlyRead.includes("/loja/consulta"));
  const cannotReadCustomers = paths({ clientes_ler: false, propostas_criar: true });
  assert.ok(!cannotReadCustomers.includes("/loja/consulta"));
  assert.ok(!cannotReadCustomers.includes("/loja/clientes"));

  const importer = paths({ clientes_ler: false, clientes_importar: true });
  assert.equal(importer.filter(path => path === "/loja/clientes/importar").length, 1);
  assert.ok(!importer.includes("/loja/clientes"));
  const regularImporter = paths({ clientes_ler: true, clientes_importar: true });
  assert.equal(regularImporter.filter(path => path === "/loja/clientes/importar").length, 1);
});

test("atalhos móveis indicam Solicitações ao abrir uma solicitação", () => {
  const { AppShell } = loadComponent("components/app-shell.tsx", "/loja/solicitacoes/nova");
  const html = renderToStaticMarkup(React.createElement(AppShell, { area: "store", role: "store_admin" }));
  const mobileNav = html.match(/<nav class="mobile-tabbar"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  assert.match(mobileNav, /href="\/loja\/solicitacoes" aria-current="page"[^>]*>[\s\S]*?Solicitações/);
  assert.deepEqual([...mobileNav.matchAll(/<a href="([^"]+)"/g)].map((match) => match[1]), ["/loja", "/loja/solicitacoes", "/loja/clientes"]);
});

test("atalhos do financeiro e do analista levam às suas rotinas", () => {
  const { AppShell } = loadComponent("components/app-shell.tsx", "/operador/conciliacao");
  const mobileNav = (operatorRole) => renderToStaticMarkup(React.createElement(AppShell, { area: "operator", operatorRole }))
    .match(/<nav class="mobile-tabbar"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  assert.match(mobileNav("finance"), /href="\/operador\/conciliacao" aria-current="page"/);
  assert.doesNotMatch(mobileNav("finance"), /href="\/operador\/financeiro"/);
  assert.match(mobileNav("analyst"), /href="\/operador\/fila"/);
});

test("Financeiro reúne somente os destinos autorizados e mantém a mensalidade isolada quando necessário", () => {
  const { storeNavigation } = loadComponent("lib/store/navigation.ts");
  const money = (member) => storeNavigation(member)[0].items.filter((item) => item.tabs.some(({ href }) => href === "/loja/financeiro" || href === "/loja/mensalidade"));
  const [module, ...extra] = money({ role: "store_admin" });
  assert.equal(module.href, "/loja/financeiro");
  assert.equal(extra.length, 0);
  assert.deepEqual(module.tabs.map(({ href }) => href), ["/loja/financeiro", "/loja/repasses", "/loja/caixa", "/loja/mensalidade", "/loja/relatorios", "/loja/cobrancas"]);
  const member = { role: "store_staff", staff_profile: "vendedor", staff_permissions: { mensalidade_ler: true } };
  assert.deepEqual(money(member).map(({ href }) => href), ["/loja/mensalidade"]);
  assert.deepEqual(money({ role: "store_staff", staff_profile: "vendedor" }), []);
});

test("a loja abre a ajuda contextual e mantém mural e metas em Mais ferramentas", () => {
  const { AppShell } = loadComponent("components/app-shell.tsx", "/loja/repasses");
  const { storeNavigation } = loadComponent("lib/store/navigation.ts");
  const member = { role: "store_admin" };
  const html = renderToStaticMarkup(React.createElement(AppShell, { area: "store", ...member }));
  const sidebar = html.match(/<nav class="sidebar-nav"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  const paths = storeNavigation(member).filter((group) => !group.tools).flatMap(({ items }) => items.flatMap(({ tabs }) => tabs.map(({ href }) => href)));
  assert.match(html, /href="\/loja\/ajuda\?tela=%2Floja%2Frepasses"/);
  assert.doesNotMatch(sidebar, /href="\/loja\/(ajuda|tutorial|treinamento|suporte|novidades)"/);
  for (const path of ["/loja/mural", "/loja/desempenho"]) assert.ok(!paths.includes(path), path);
  const tools = sidebar.split("<span>Mais ferramentas</span>")[1] ?? "";
  for (const path of ["/loja/mural", "/loja/desempenho"]) assert.ok(tools.includes(`href="${path}"`), path);
  const { AppShell: HelpShell } = loadComponent("components/app-shell.tsx", "/loja/ajuda");
  const help = renderToStaticMarkup(React.createElement(HelpShell, { area: "store", ...member }));
  const helpTabs = help.match(/<nav class="module-tabs"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  for (const path of ["ajuda", "tutorial", "treinamento", "novidades", "suporte"]) assert.ok(helpTabs.includes(`href="/loja/${path}"`), path);
});

test("Cobrança concentra os envios e Financeiro mantém abas compatíveis com cada papel", () => {
  const render = (pathname, operatorRole) => {
    const { AppShell } = loadComponent("components/app-shell.tsx", pathname);
    const html = renderToStaticMarkup(React.createElement(AppShell, { area: "operator", operatorRole }));
    return { sidebar: html.match(/<nav class="sidebar-nav"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "", tabs: html.match(/<nav class="module-tabs"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "" };
  };
  const { sidebar, tabs } = render("/operador/movimentacoes", "finance");
  assert.match(sidebar, /<a(?=[^>]*href="\/operador\/conciliacao")(?=[^>]*aria-current="page")/);
  assert.doesNotMatch(sidebar, /href="\/operador\/(financeiro|movimentacoes|repasses|fechamento)"/);
  assert.match(tabs, /<a(?=[^>]*href="\/operador\/movimentacoes")(?=[^>]*aria-current="page")/);
  assert.doesNotMatch(render("/operador/conciliacao", "analyst").tabs, /href="\/operador\/(movimentacoes|tesouraria|custos)"/);
  const deliveries = render("/operador/entregas", "admin");
  assert.match(deliveries.sidebar, /<a(?=[^>]*href="\/operador\/cobranca-hoje")(?=[^>]*aria-current="page")/);
  assert.match(deliveries.tabs, /<a(?=[^>]*href="\/operador\/entregas")(?=[^>]*aria-current="page")/);
  assert.doesNotMatch(deliveries.tabs, /href="\/operador\/(cobrancas\/(lote|lembretes)|mensagens|whatsapp)"/);
  assert.match(render("/operador/cobrancas/lembretes", "admin").tabs, /<a(?=[^>]*href="\/operador\/cobrancas\/lembretes")(?=[^>]*aria-current="page")/);
});

test("a loja tem oito entradas no dia a dia e o resto fechado em Mais ferramentas", () => {
  const { AppShell } = loadComponent("components/app-shell.tsx", "/loja/fichas");
  const { storeNavigation } = loadComponent("lib/store/navigation.ts");
  const member = { role: "store_admin" };
  const groups = storeNavigation(member);
  assert.deepEqual(groups.map(({ label }) => label), ["Dia a dia", "Mais ferramentas"]);
  assert.deepEqual(groups[0].items.map(({ href }) => href), ["/loja", "/loja/solicitacoes", "/loja/fichas", "/loja/clientes", "/loja/pre-aprovados", "/loja/produtos", "/loja/financeiro", "/loja/perfil"]);
  const html = renderToStaticMarkup(React.createElement(AppShell, { area: "store", ...member }));
  const sidebar = html.match(/<nav class="sidebar-nav"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  const mobile = html.match(/<nav class="mobile-tabbar"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  assert.match(sidebar, /<a(?=[^>]*href="\/loja\/fichas")(?=[^>]*aria-current="page")/);
  assert.match(sidebar, /<details class="sidebar-fold">/);
  assert.match(mobile, /<button[^>]*aria-current="location"/);
});

test("operador vê o dia a dia e o grupo da tela aberta já vem aberto", () => {
  const { AppShell } = loadComponent("components/app-shell.tsx", "/operador/saude");
  const html = renderToStaticMarkup(React.createElement(AppShell, { area: "operator", operatorRole: "admin" }));
  const sidebar = html.match(/<nav class="sidebar-nav"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  const folds = [...sidebar.matchAll(/<details class="sidebar-fold"( open="")?><summary[^>]*><span>([^<]+)</g)].map((match) => [match[2], Boolean(match[1])]);
  assert.deepEqual(folds, [["Ajustes", true]]);
  assert.match(sidebar, /<a(?=[^>]*href="\/operador\/saude")(?=[^>]*aria-current="page")/);
});

test("uma ferramenta aberta mantém seu grupo aberto e todas as abas à vista", () => {
  const { AppShell } = loadComponent("components/app-shell.tsx", "/loja/consultas");
  const html = renderToStaticMarkup(React.createElement(AppShell, { area: "store", role: "store_admin" }));
  const sidebar = html.match(/<nav class="sidebar-nav"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  assert.match(sidebar, /<details class="sidebar-fold" open=""><summary[^>]*><span>Mais ferramentas<\/span>/);
  assert.match(sidebar, /href="\/loja\/perfil"/);
  const tabs = html.match(/<nav class="module-tabs"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  const { storeNavigation } = loadComponent("lib/store/navigation.ts");
  const consultations = storeNavigation({ role: "store_admin" }).flatMap(group => group.items).find(item => item.href === "/loja/consultas");
  for (const tab of consultations.tabs) assert.ok(tabs.includes(`href="${tab.href}"`), tab.href);
  assert.doesNotMatch(tabs, /<details|<summary/);
});

test("a navegação agrupa por setor, deixa funções sem uso fora do dia a dia e não muda permissões", () => {
  const { operatorNavigation } = loadComponent("lib/operator/navigation.ts");
  const modules = (role) => operatorNavigation(role).flatMap((group) => group.items);
  const sector = (role, label) => modules(role).find((item) => item.label === label)?.tabs.map((tab) => tab.href) ?? [];
  assert.deepEqual(operatorNavigation("admin").map((group) => group.label), ["Mesa", "Originação", "Carteira", "Relacionamento", "Controle", "Ajustes"]);
  assert.deepEqual(modules("admin").slice(0, 9).map((item) => item.label), ["Minha mesa", "Comercial", "Crédito", "Formalização", "Cobrança", "Financeiro", "Atendimento", "Risco e compliance", "Diretoria"]);
  for (const item of modules("admin")) assert.ok(item.tabs.filter((tab) => !tab.more && !tab.contextual).length <= 5, item.label);
  assert.ok(sector("admin", "Formalização").includes("/operador/contratos"));
  assert.ok(sector("analyst", "Formalização").includes("/operador/identidade"));
  assert.ok(sector("admin", "Cobrança").includes("/operador/contatos-invalidos"));
  assert.ok(sector("admin", "Financeiro").includes("/operador/mensalidades"));
  const waiting = sector("admin", "Funções em espera");
  for (const path of ["/operador/rua", "/operador/prospeccao", "/operador/funil-comercial", "/operador/indicacoes", "/operador/avaliacoes", "/operador/comunicados", "/operador/avisos-clientes", "/operador/tv", "/operador/demonstracao"]) {
    assert.ok(waiting.includes(path), path);
    assert.ok(!modules("analyst").some((item) => item.tabs.some((tab) => tab.href === path)), path);
  }
  for (const path of ["/operador/mensagens", "/operador/whatsapp"]) {
    assert.ok(sector("admin", "Configurações").includes(path));
    assert.ok(!sector("analyst", "Configurações").includes(path));
  }
  assert.ok(!sector("analyst", "Financeiro").includes("/operador/custos"));
});

test("o diretório e a ajuda contextual compartilham os destinos permitidos", () => {
  const { storeHelpNavigation } = loadComponent("lib/store/navigation.ts");
  const tabs = (member) => storeHelpNavigation(member).items[0].tabs.map((tab) => tab.href);
  assert.ok(tabs({ role: "store_admin" }).includes("/loja/suporte"));
  assert.ok(!tabs({ role: "store_staff", staff_profile: "vendedor", staff_permissions: { suporte_ler: false } }).includes("/loja/suporte"));
  const page = readFileSync(new URL("../src/app/loja/modulos/page.tsx", import.meta.url), "utf8");
  assert.match(page, /storeHelpNavigation\(membership\)/);
  const readStorePage = (source) => readFileSync(new URL(`../src/app/loja/${source}/page.tsx`, import.meta.url), "utf8");
  assert.match(readStorePage("cobrancas"), /<FinanceHeading\b[^>]*backHref="\/loja\/financeiro"/);
  for (const source of ["orcamentos", "pos-venda"]) {
    assert.ok(readStorePage(source).includes('parent="Mais ferramentas" href="/loja/modulos#mais-ferramentas"'));
  }
});

test("seções irmãs do operador têm descrição e o papel define a primeira área", () => {
  const { operatorNavigation } = loadComponent("lib/operator/navigation.ts");
  for (const [role, first] of [["admin", ["Minha mesa"]], ["finance", ["Minha mesa", "Financeiro", "Cobrança"]], ["analyst", ["Minha mesa", "Crédito", "Formalização"]]]) {
    const groups = operatorNavigation(role);
    assert.deepEqual(groups[0].items.map((item) => item.label), first);
    assert.ok(groups.flatMap(group => group.items.flatMap(item => item.tabs)).every(tab => tab.description), role);
  }
  const { AppShell } = loadComponent("components/app-shell.tsx", "/operador/conciliacao");
  const html = renderToStaticMarkup(React.createElement(AppShell, { area: "operator", operatorRole: "admin" }));
  assert.match(html, /class="module-purpose">Resolva divergências/);
});

test("relatórios ocasionais ficam no menu Mais da Diretoria", () => {
  const { operatorNavigation } = loadComponent("lib/operator/navigation.ts");
  const tabs = operatorNavigation("admin").flatMap((group) => group.items).find((item) => item.label === "Diretoria").tabs;
  assert.equal(tabs.find((tab) => tab.href === "/operador/relatorios/montar")?.more, true);
  assert.deepEqual(tabs.filter((tab) => !tab.more).map((tab) => tab.href), ["/operador/painel", "/operador/indicadores", "/operador/indicadores/risco", "/operador/relatorios"]);
});

test("a administração das lojas abre o menu só para responsáveis com a rede confirmada", () => {
  const { storeNavigation } = loadComponent("lib/store/navigation.ts");
  const nav = (role, options) => storeNavigation({ role }, options).find((group) => group.tools).items;
  const first = (role) => storeNavigation({ role }, { multiUnit: true, networkAdmin: true })[0];
  assert.equal(first("store_admin").focus, true);
  assert.equal(first("store_admin").items[0].href, "/unidades/equipe");
  assert.ok(first("store_admin").items.every((item) => item.href.startsWith("/unidades")));
  assert.equal(first("store_staff").focus, undefined);
  assert.ok(nav("store_admin", { multiUnit: true }).some((item) => item.href === "/unidades/resumo" && item.label === "Unidades"));
  assert.ok(!nav("store_staff", { multiUnit: true, networkAdmin: true }).some((item) => item.href.startsWith("/unidades")));
});

test("a entrada do operador preserva os filtros e usa o destino da marca para cada papel", () => {
  const { operatorHomeHref } = loadComponent("lib/operator/navigation.ts");
  const params = { filtro: ["aberta", "em análise"], vazio: "", ignorado: undefined };
  assert.equal(operatorHomeHref("finance", params), "/operador/conciliacao?filtro=aberta&filtro=em+an%C3%A1lise&vazio=");
  assert.equal(operatorHomeHref("analyst"), "/operador/fila");
  assert.equal(operatorHomeHref("admin"), "/operador/caixa");
  assert.equal(operatorHomeHref(null), "/operador/fila");
  const read = (path) => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  assert.match(read("app/operador/page.tsx"), /await requireOperator\(\)[\s\S]*operatorHomeHref\(membership\.operator_role, await searchParams\)/);
  assert.match(read("app/inicio/page.tsx"), /operatorHomeHref\(context\.membership\.operator_role, operatorParams\)/);
  assert.match(read("components/app-shell.tsx"), /operatorHomeHref\(operatorRole\)/);
  assert.match(read("proxy.ts"), /const adminHosts = configuredHosts\("ADMIN_HOST", "ADMIN_HOST_ALIASES"\)/);
  assert.match(read("proxy.ts"), /if \(pathname === "\/"\) return to\(host === adminHost \? adminHost : host, `\/operador\$\{search\}`\)/);
});

test("solicitation rows open their own detail and keep accessible selection", () => {
  const table = readFileSync(new URL("../src/app/operador/solicitacoes/operator-application-table.tsx", import.meta.url), "utf8");
  assert.match(table, /queue_return=/);
  assert.match(table, /aria-label=\{`Selecionar \$\{row\.customer\}`\}/);
});

test("settings uses a single section navigator with only the store member's available routes", () => {
  const { AppShell } = loadComponent("components/app-shell.tsx", "/loja/notificacoes/preferencias");
  const render = (props) => renderToStaticMarkup(React.createElement(AppShell, { area: "store", ...props }, "CONTEUDO"));
  const owner = render({ role: "store_admin" });
  const nav = owner.match(/<nav class="settings-nav"[^>]*>(.*?)<\/nav>/s)?.[1];
  assert.ok(nav);
  assert.match(nav, /href="\/loja\/notificacoes\/preferencias" aria-current="page"/);
  assert.equal([...nav.matchAll(/<a /g)].length, 7);
  assert.doesNotMatch(owner, /class="module-tabs"/);
  assert.match(owner, /value="\/loja\/notificacoes\/preferencias" selected=""/);
  const seller = render({ role: "store_staff", staffProfile: "vendedor" });
  const sellerNav = seller.match(/<nav class="settings-nav"[^>]*>(.*?)<\/nav>/s)?.[1];
  assert.ok(sellerNav);
  assert.doesNotMatch(sellerNav, /\/loja\/(equipe|contratos|integracoes|repasses\/conta)/);
  const blocked = render({ role: "store_admin", blocked: true });
  assert.doesNotMatch(blocked, /class="settings-nav"/);
  assert.match(blocked, /CONTEUDO/);
});


test("the finance module keeps expenses in its Mais menu for finance roles only", () => {
  const { operatorNavigation } = loadComponent("lib/operator/navigation.ts");
  const financeModule = operatorNavigation("admin").flatMap(group => group.items).find(item => item.tabs.some(tab => tab.href === "/operador/conciliacao"));
  const expenses = financeModule?.tabs.find(tab => tab.href === "/operador/custos");
  assert.equal(expenses?.label, "Despesas");
  assert.equal(expenses?.more, true);
  assert.ok(!operatorNavigation("analyst").flatMap(group => group.items).some(item => item.tabs.some(tab => tab.href === "/operador/custos")));
});
