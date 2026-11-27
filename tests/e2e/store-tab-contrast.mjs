import assert from "node:assert/strict";
import { launch } from "./_cdp.mjs";

const url = new URL(process.argv[2] ?? "http://127.0.0.1:3139");
if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) {
  throw new Error("Use o servidor local com dados fictícios.");
}

function currentContrast() {
  const link = document.querySelector('.module-tabs a[aria-current="page"]');
  if (link?.textContent !== "Catálogo" || !link.getClientRects().length) return null;
  const canvas = Object.assign(document.createElement("canvas"), { width: 1, height: 1 });
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const luminance = (paint) => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = paint;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data;
    if (alpha !== 255) return null;
    const f = (value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const { color, backgroundColor } = getComputedStyle(link);
  const foreground = luminance(color), background = luminance(backgroundColor);
  if (foreground === null || background === null) return 0;
  return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
}

const browser = await launch(url.origin);
try {
  await browser.send("Network.setBypassServiceWorker", { bypass: true });
  await browser.cookies([["cmp_preview_role", "store_admin"], ["cmp_preview_browser", "1"]]);
  for (const width of [390, 640, 1280]) {
    await browser.viewport(width, 844);
    await browser.open("/loja/produtos/estoque");
    const samples = await browser.evaluate(`new Promise(resolve => {
      const ratio = ${currentContrast};
      const result = [];
      const began = performance.now();
      document.querySelector('.module-tabs a[href="/loja/produtos"]').click();
      function sample(now) {
        const current = ratio();
        if (current !== null) result.push(current);
        if (now - began < 1000) requestAnimationFrame(sample);
        else resolve(result);
      }
      requestAnimationFrame(sample);
    })`);
    assert.ok(samples.length > 2, `${width}px: amostragem da troca de abas`);
    assert.ok(Math.min(...samples) >= 4.5, `${width}px: contraste durante a troca de abas`);
    for (const theme of ["dark", "contrast"]) {
      await browser.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
      assert.ok(await browser.evaluate(`(${currentContrast})()`) >= 4.5, `${width}px: contraste no tema ${theme}`);
    }
    assert.deepEqual(browser.errors, []);
  }
  console.log("Contraste da aba Catálogo verificado durante a navegação em 390, 640 e 1280 px e nos temas escuro e de alto contraste.");
} finally {
  await browser.close();
}
