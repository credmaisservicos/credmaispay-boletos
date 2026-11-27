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
        // Edge may background this tab after an emulation change. React reveals streamed HTML in a frame.
        await browser.send("Page.bringToFront");
        for (let attempt = 0; attempt < 50; attempt++) {
          if (await browser.evaluate(`document.visibilityState === 'visible' &&
            [...document.querySelectorAll('main h1')].some(node => node.getClientRects().length)`)) break;
          await browser.pause(100);
        }
        const document = await browser.evaluate(`({
          path: location.pathname,
          headings: [...document.querySelectorAll('main h1')].filter(node => node.getClientRects().length)
            .map(node => node.textContent.trim()).filter(Boolean),
          overflow: document.documentElement.scrollWidth - innerWidth,
          visibility: document.visibilityState,
        })`);
        const { nodes } = await browser.send("Accessibility.getFullAXTree");
        const visible = nodes.filter(node => !node.ignored);
        const unnamed = visible.filter(node => actionRoles.has(node.role?.value) && !node.name?.value?.trim()).map(node => node.role.value);
        const landmarks = visible.map(node => node.role?.value).filter(role => role === "main" || role === "navigation");
        const tableName = { "/loja/fichas": "Fichas recebidas", "/loja/solicitacoes": "Solicitações da loja" }[path];
        const tableRoles = tableName ? {
          named: visible.some(node => node.role?.value === "table" && node.name?.value === tableName),
          headers: visible.filter(node => node.role?.value === "columnheader" && node.name?.value?.trim()).length,
          rows: visible.filter(node => node.role?.value === "row").length,
          cells: visible.filter(node => node.role?.value === "cell").length,
        } : null;
        const bulkSelect = path === "/loja/solicitacoes" ? visible.filter(node => node.role?.value === "checkbox"
          && node.name?.value === "Selecionar todas as solicitações desta página").length : null;
        const checkboxTargets = tableName ? await browser.evaluate(`(() => {
          const labels = [...document.querySelectorAll('label.lv-check-target')].filter(node => node.getClientRects().length);
          return labels.length > 0 && labels.every(node => { const box = node.getBoundingClientRect(); return box.width >= 44 && box.height >= 44; });
        })()`) : null;
        await browser.tab();
        const focus = await browser.evaluate(`document.activeElement !== document.body &&
          document.activeElement.matches(':focus-visible')`);
        const expectsHeaderSearch = (path.startsWith("/loja") && width > 850) || (path.startsWith("/operador") && width > 700);
        const headerSearch = await browser.evaluate(`(() => {
          const input = document.querySelector('.topbar .topbar-search > input[type="search"]');
          if (!input?.getClientRects().length) return null;
          const { width, height } = input.getBoundingClientRect();
          const previous = document.activeElement;
          input.focus({ preventScroll: true });
          const { outlineStyle, outlineWidth } = getComputedStyle(input.form);
          const visibleFocus = document.activeElement === input && input.matches(':focus-visible')
            && outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2;
          previous?.focus({ preventScroll: true });
          return { width, height, visibleFocus, tabIndex: input.tabIndex };
        })()`);
        const headerSearchPass = expectsHeaderSearch
          ? headerSearch?.width >= 44 && headerSearch.height >= 44 && headerSearch.visibleFocus && headerSearch.tabIndex === 0
          : headerSearch === null;
        const audit = await browser.evaluate(AUDIT);
        const pass = document.path === path && document.visibility === "visible" && document.headings.length > 0 && document.overflow <= 1
          && Boolean(focus) && headerSearchPass && browser.errors.length === 0
          && (!tableRoles || (tableRoles.named && tableRoles.headers >= 4 && tableRoles.rows > 1 && tableRoles.cells > 0 && checkboxTargets))
          && (bulkSelect === null || bulkSelect === 1);
        if (!pass) failingRoutes++;
        console.log(JSON.stringify({ path, width, pass, ...document, focus, headerSearch, landmarks, unnamed, tableRoles, bulkSelect, checkboxTargets, audit, errors: browser.errors }));
      }
    }
  }
  console.log(JSON.stringify({ checked: groups.reduce((total, [, paths]) => total + paths.length, 0) * widths.length, failingRoutes }));
  if (failingRoutes) process.exitCode = 1;
} finally {
  await browser.close();
}
