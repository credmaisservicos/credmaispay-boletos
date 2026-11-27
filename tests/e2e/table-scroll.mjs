import assert from "node:assert/strict";
import { launch } from "./_cdp.mjs";

const url = new URL(process.argv[2] ?? "http://127.0.0.1:3139");
if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) {
  throw new Error("Use o servidor local com dados fictícios.");
}

const browser = await launch(url.origin);
const operator = [["cmp_preview_role", "operator"], ["cmp_preview_browser", "1"]];
const store = [["cmp_preview_role", "store_admin"], ["cmp_preview_browser", "1"]];

async function openTable(path, selector, width) {
  await browser.viewport(width, 844);
  await browser.open(path);
  await browser.send("Page.bringToFront");
  for (let attempt = 0; attempt < 50; attempt++) {
    const table = await browser.evaluate(`(() => {
      const table = document.querySelector(${JSON.stringify(selector)});
      if (!table?.getClientRects().length) return null;
      const region = table.parentElement;
      return { role: region.getAttribute('role'), label: region.getAttribute('aria-label'), tabIndex: region.tabIndex,
        display: getComputedStyle(table).display, wide: region.scrollWidth > region.clientWidth,
        fitsViewport: document.documentElement.scrollWidth - innerWidth <= 1 };
    })()`);
    if (table) return table;
    await browser.pause(100);
  }
  assert.fail(`${path} at ${width}px: missing visible table ${selector}`);
}

async function printTable(selector) {
  await browser.send("Emulation.setEmulatedMedia", { media: "print" });
  try {
    // CDP acknowledges the emulation command before the style tree reflects the media change.
    const styles = await browser.evaluate(`new Promise(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const table = document.querySelector(${JSON.stringify(selector)});
        const region = table.parentElement;
        resolve({ print: matchMedia('print').matches, overflowX: getComputedStyle(region).overflowX,
          maxHeight: getComputedStyle(region).maxHeight, display: getComputedStyle(table).display,
          minWidth: getComputedStyle(table).minWidth });
      }));
    })`);
    const { print, ...tableStyles } = styles;
    assert.equal(print, true, `Edge must apply print media before checking ${selector}`);
    return tableStyles;
  } finally {
    await browser.send("Emulation.setEmulatedMedia", { media: "" });
  }
}

try {
  await browser.send("Network.setBypassServiceWorker", { bypass: true });
  await browser.cookies(operator);
  const table = await openTable("/operador/clientes", ".cl-table", 390);
  assert.deepEqual(table, {
    role: "region", label: "Clientes encontrados", tabIndex: 0, display: "table", wide: true, fitsViewport: true,
  });

  const { nodes } = await browser.send("Accessibility.getFullAXTree");
  assert.ok(nodes.some(node => !node.ignored && node.role?.value === "table"));
  assert.ok(nodes.some(node => !node.ignored && node.role?.value === "columnheader" && node.name?.value));

  await browser.evaluate("document.querySelector('.cl-scroll').focus()");
  assert.equal(await browser.evaluate("document.activeElement.matches('.cl-scroll:focus-visible')"), true);
  await browser.key("ArrowRight", "ArrowRight", 39);
  for (let attempt = 0; attempt < 20 && !await browser.evaluate("document.querySelector('.cl-scroll').scrollLeft > 0"); attempt++) await browser.pause(50);
  assert.ok(await browser.evaluate("document.querySelector('.cl-scroll').scrollLeft > 0"));

  const printStyles = { overflowX: "visible", maxHeight: "none", display: "table", minWidth: "0px" };
  assert.deepEqual(await printTable(".cl-table"), printStyles);
  assert.deepEqual(browser.errors, []);

  const addedWrappers = [
    [operator, [
      ["/operador/configuracoes/taxas", "section[aria-labelledby=rates-preview-title] table"],
      ["/operador/configuracoes/parcelamento", "section[aria-labelledby=installments-preview-title] table"],
      ["/operador/fechamento", "table.fc-table"],
    ]],
    [store, [
      ["/loja/repasses", "table.rp-cal-grid"],
    ]],
  ];
  for (const [session, routes] of addedWrappers) {
    await browser.cookies(session);
    for (const [path, selector] of routes) {
      for (const width of [390, 640]) {
        const table = await openTable(path, selector, width);
        assert.ok(table.label);
        assert.deepEqual([table.role, table.tabIndex, table.display, table.fitsViewport], ["region", 0, "table", true], `${path} at ${width}px`);
        assert.deepEqual(await printTable(selector), printStyles, `${path} print styles at ${width}px`);
        assert.deepEqual(browser.errors, []);
      }
    }
  }

  const purchases = ".customer-sales-table";
  const customer = "/loja/clientes/00000000-0000-4000-8002-000000000005?aba=compras";
  for (const width of [390, 640]) {
    const table = await openTable(customer, purchases, width);
    assert.deepEqual([table.role, table.label, table.display, table.wide, table.fitsViewport], ["region", "Compras e parcelas", "table", false, true]);
    assert.equal(await browser.evaluate(`getComputedStyle(document.querySelector('${purchases} tbody tr')).display`), "grid");
    const { nodes } = await browser.send("Accessibility.getFullAXTree");
    const axTable = nodes.find(node => !node.ignored && node.role?.value === "table" && node.name?.value === table.label);
    assert.ok(axTable);
    const headers = nodes.filter(node => !node.ignored && node.role?.value === "columnheader");
    assert.deepEqual(headers.map(node => node.name?.value), ["Compra", "Valor", "Parcelas", "Em aberto", "Situação", "Carnê"]);
    assert.deepEqual(await printTable(purchases), printStyles);
  }
  assert.deepEqual(browser.errors, []);
  console.log("Rolagem por teclado em Clientes e estilos de cinco tabelas em telas pequenas e impressão verificados no Edge.");
} finally {
  await browser.close();
}
