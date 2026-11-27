import assert from "node:assert/strict";
import { launch } from "./_cdp.mjs";

// A standalone build uses an HTTPS APP_URL for the example link and QR. The browser stays on loopback.
const url = new URL(process.argv[2] ?? "http://127.0.0.1:3139");
if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) {
  throw new Error("Use o servidor local com dados fictícios.");
}

const browser = await launch(url.origin);

async function open(path, expectedTitle) {
  await browser.open(path);
  await browser.send("Page.bringToFront");
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await browser.evaluate("!!document.querySelector('main h1')?.getClientRects().length")) break;
    await browser.pause(100);
  }
  assert.match(await browser.text("main h1"), expectedTitle, path);
  assert.ok(await browser.evaluate("document.documentElement.scrollWidth - innerWidth <= 1"), `${path} cabe na tela`);
}

async function measure(selectors) {
  return browser.evaluate(`(() => {
    return ${JSON.stringify(selectors)}.map(selector => {
      const node = document.querySelector(selector);
      const rect = node?.getBoundingClientRect();
      if (!rect?.width || !rect.height) return null;
      return { top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
    });
  })()`);
}

function align(field, button, width) {
  assert.ok(field && button, "campo e ação visíveis");
  assert.ok(button.height >= 44, "ação com tamanho de toque suficiente");
  if (width === 390) assert.ok(button.top >= field.bottom, "botão abaixo do campo no celular");
  else assert.ok(Math.abs(field.bottom - button.bottom) <= 2, "campo e botão alinhados na base");
}

try {
  await browser.cookies([["cmp_preview_role", "store_admin"], ["cmp_preview_browser", "1"]]);
  await browser.send("Network.setBypassServiceWorker", { bypass: true });
  for (const width of [390, 1280]) {
    await browser.viewport(width, 900);
    await open("/loja/perfil", /Dados da loja/);
    assert.equal(await browser.evaluate("document.querySelector('#identificacao').querySelectorAll('input, select, textarea').length"), 0);
    assert.match(await browser.text("#identificacao"), /Razão social.*CNPJ.*Endereço/s);
    assert.deepEqual(await browser.evaluate(`Array.from(document.querySelectorAll('.store-profile-actions input:not([type=hidden])')).map(input => input.name)`), ["phone", "email", "whatsapp"]);
    align(...await measure(["#store-email", ".store-profile-actions-pair > button"]), width);
    align(...await measure(["#store-whatsapp", "#whatsapp .store-profile-actions > button"]), width);

    await open("/loja/divulgacao", /divulga|ficha/i);
    align(...await measure(["#store-logo", ".store-profile-actions > button"]), width);

    await open("/loja/produtos", /Produtos/);
    const [panel, search, order, button] = await measure([".pk-filters", "#busca", "#catalog-order", ".pk-filters button[type=submit]"]);
    assert.ok(panel && search && order && button, "a busca, a ordenação e a ação aparecem");
    if (width === 390) assert.ok(search.width >= panel.width * 0.85 && button.top >= order.bottom);
    else {
      assert.ok(search.width > order.width, "a busca ocupa mais espaço que a ordenação");
      assert.ok(Math.abs(search.bottom - order.bottom) <= 2);
      align(order, button, width);
    }

    await open("/loja/produtos/novo", /Novo produto|Cadastrar produto/);
    for (const id of ["p-name", "p-price", "p-unit", "p-description"]) {
      assert.ok(await browser.evaluate(`(() => {
        const field = document.getElementById(${JSON.stringify(id)});
        return !!field?.labels?.length && field.getBoundingClientRect().width > 100;
      })()`), `${id} tem rótulo associado e largura para edição`);
    }
    assert.equal(await browser.evaluate("document.querySelector('#p-price').inputMode"), "decimal");
    await browser.type("#p-price", "1,50,0");
    assert.equal(await browser.evaluate("document.querySelector('#p-price').validity.customError"), true);
    await browser.type("#p-price", "1.500,05");
    assert.deepEqual(await browser.evaluate(`(() => {
      const input = document.querySelector('#p-price');
      return { value: input.value, valid: input.validity.valid };
    })()`), { value: "1.500,05", valid: true });
  }
  assert.deepEqual(browser.errors, []);
  console.log("Perfil, logotipo, busca, cadastro de produtos e valor em reais conferidos a 390 e 1.280 px.");
} finally {
  await browser.close();
}
