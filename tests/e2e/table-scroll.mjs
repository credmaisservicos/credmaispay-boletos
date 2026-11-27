import assert from "node:assert/strict";
import { launch } from "./_cdp.mjs";

const url = new URL(process.argv[2] ?? "http://127.0.0.1:3139");
if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) {
  throw new Error("Use o servidor local com dados fictícios.");
}

const browser = await launch(url.origin);
try {
  await browser.send("Network.setBypassServiceWorker", { bypass: true });
  await browser.cookies([["cmp_preview_role", "operator"], ["cmp_preview_browser", "1"]]);
  await browser.viewport(390, 844);
  await browser.open("/operador/clientes");
  await browser.send("Page.bringToFront");
  let table;
  for (let attempt = 0; attempt < 50; attempt++) {
    table = await browser.evaluate(`(() => {
      const region = document.querySelector('.cl-scroll');
      const table = region?.querySelector('table');
      if (!table?.getClientRects().length) return null;
      return { role: region.getAttribute('role'), label: region.getAttribute('aria-label'), tabIndex: region.tabIndex,
        display: getComputedStyle(table).display, wide: region.scrollWidth > region.clientWidth,
        overflow: document.documentElement.scrollWidth - innerWidth };
    })()`);
    if (table) break;
    await browser.pause(100);
  }
  assert.deepEqual(table && { ...table, overflow: table.overflow <= 1 }, {
    role: "region", label: "Clientes encontrados", tabIndex: 0, display: "table", wide: true, overflow: true,
  });

  const { nodes } = await browser.send("Accessibility.getFullAXTree");
  assert.ok(nodes.some(node => !node.ignored && node.role?.value === "table"));
  assert.ok(nodes.some(node => !node.ignored && node.role?.value === "columnheader" && node.name?.value));

  await browser.evaluate("document.querySelector('.cl-scroll').focus()");
  assert.equal(await browser.evaluate("document.activeElement.matches('.cl-scroll:focus-visible')"), true);
  await browser.key("ArrowRight", "ArrowRight", 39);
  for (let attempt = 0; attempt < 20 && !await browser.evaluate("document.querySelector('.cl-scroll').scrollLeft > 0"); attempt++) await browser.pause(50);
  assert.ok(await browser.evaluate("document.querySelector('.cl-scroll').scrollLeft > 0"));

  await browser.send("Emulation.setEmulatedMedia", { media: "print" });
  const print = await browser.evaluate(`(() => {
    const region = document.querySelector('.cl-scroll');
    const table = region.querySelector('table');
    return { overflowX: getComputedStyle(region).overflowX, maxHeight: getComputedStyle(region).maxHeight,
      display: getComputedStyle(table).display, minWidth: getComputedStyle(table).minWidth };
  })()`);
  assert.deepEqual(print, { overflowX: "visible", maxHeight: "none", display: "table", minWidth: "0px" });
  assert.deepEqual(browser.errors, []);
  console.log("Tabela nativa, região de rolagem pelo teclado e estilos de impressão verificados a 390 px.");
} finally {
  await browser.close();
}
