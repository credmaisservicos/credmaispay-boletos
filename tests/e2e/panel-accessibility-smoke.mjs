import { AUDIT, launch } from "./_cdp.mjs";

const url = new URL(process.argv[2] ?? "http://127.0.0.1:3139");
if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) {
  throw new Error("Use o servidor local com dados fictícios.");
}

const storeSession = [["cmp_preview_role", "store_admin"], ["cmp_preview_browser", "1"]];
const operatorSession = [["cmp_preview_role", "operator"], ["cmp_preview_browser", "1"]];
const customerSession = [["cmp_cliente_demo", "1"]];
const groups = [
  [storeSession, ["/loja", "/loja/fichas", "/loja/solicitacoes", "/loja/produtos"]],
  [operatorSession, ["/operador/fila", "/operador/lojas", "/operador/vendas", "/operador/pre-aprovados"]],
  [customerSession, ["/cliente/inicio", "/cliente/pagamentos", "/cliente/mais"]],
];
const widths = [390, 640, 1280];
const actionRoles = new Set(["button", "link", "checkbox", "radio", "combobox", "searchbox", "textbox", "spinbutton", "switch"]);
const browser = await launch(url.origin);
let failingRoutes = 0;
try {
  await browser.send("Network.setBypassServiceWorker", { bypass: true });
  for (const [cookies, paths] of groups) {
    await browser.cookies(cookies);
    for (const width of widths) {
      await browser.viewport(width, 844);
      for (const path of paths) {
        await browser.open(path);
        const document = await browser.evaluate(`({
          path: location.pathname,
          headings: [...document.querySelectorAll('h1')].map(node => node.textContent.trim()).filter(Boolean),
          overflow: document.documentElement.scrollWidth - innerWidth
        })`);
        const { nodes } = await browser.send("Accessibility.getFullAXTree");
        const visible = nodes.filter(node => !node.ignored);
        const unnamed = visible.filter(node => actionRoles.has(node.role?.value) && !node.name?.value?.trim()).map(node => node.role.value);
        const landmarks = visible.map(node => node.role?.value).filter(role => role === "main" || role === "navigation");
        await browser.tab();
        const focus = await browser.evaluate(`document.activeElement !== document.body &&
          document.activeElement.matches(':focus-visible')`);
        const audit = await browser.evaluate(AUDIT);
        const pass = document.path === path && document.headings.length > 0 && document.overflow <= 1
          && Boolean(focus) && browser.errors.length === 0;
        if (!pass) failingRoutes++;
        console.log(JSON.stringify({ path, width, pass, ...document, focus, landmarks, unnamed, audit, errors: browser.errors }));
      }
    }
  }
  console.log(JSON.stringify({ checked: groups.reduce((total, [, paths]) => total + paths.length, 0) * widths.length, failingRoutes }));
  if (failingRoutes) process.exitCode = 1;
} finally {
  await browser.close();
}
