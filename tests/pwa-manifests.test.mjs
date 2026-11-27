import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const host = { ADMIN_HOST: "operador.example.test", STORE_HOST: "loja.example.test" };
const { panelForHost } = loadTs("src/app/instalar/panel-host.ts", {}, host);
const origin = "https://loja.example.test";

async function panelManifest(domain) {
  const { default: manifest } = loadTs("src/app/manifest.ts", {
    "next/headers": { headers: async () => new Headers({ host: domain }) },
    "./instalar/panel-host": { panelForHost },
  });
  return manifest();
}

const customerRoute = loadTs("src/app/cliente/manifest.webmanifest/route.ts");

test("installed apps retain their IDs and launch the intended panel with an in-scope shortcut", async () => {
  const store = await panelManifest(host.STORE_HOST);
  const response = customerRoute.GET();
  assert.equal(response.headers.get("content-type"), "application/manifest+json");
  const customer = await response.json();
  for (const [manifest, id, scope, name, destination, page] of [
    [store, "/loja", "/loja", "Nova solicitação", "/loja/solicitacoes/nova", "src/app/loja/solicitacoes/nova/page.tsx"],
    [customer, "/cliente/inicio", "/cliente", "Pagar parcela", "/cliente/pagamentos", "src/app/cliente/(app)/pagamentos/page.tsx"],
  ]) {
    assert.equal(manifest.id, id);
    assert.equal(manifest.start_url, id);
    assert.equal(manifest.scope, scope);
    assert.equal(manifest.lang, "pt-BR");
    assert.deepEqual(manifest.categories, ["finance", "business"]);
    assert.deepEqual(manifest.shortcuts, [{ name, url: destination }]);
    assert.equal(new URL(destination, origin).origin, origin);
    assert.ok(destination.startsWith(`${scope}/`));
    assert.ok(existsSync(new URL(`../${page}`, import.meta.url)));
  }
  const operator = await panelManifest(host.ADMIN_HOST);
  assert.equal(operator.id, "/operador");
  assert.equal(operator.start_url, "/operador/fila");
  assert.equal(operator.scope, "/");
});

test("both install manifests reference real, labelled phone and desktop screenshots", async () => {
  for (const manifest of [await panelManifest(host.STORE_HOST), await customerRoute.GET().json()]) {
    assert.deepEqual(new Set(manifest.screenshots.map(item => item.form_factor)), new Set(["narrow", "wide"]));
    for (const screenshot of manifest.screenshots) {
      const bytes = readFileSync(new URL(`../public${screenshot.src}`, import.meta.url));
      assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
      assert.equal(screenshot.type, "image/png");
      assert.ok(screenshot.label.trim());
      const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
      assert.equal(screenshot.sizes, `${width}x${height}`);
      assert.ok(width >= 320 && height >= 320);
      assert.equal(width > height, screenshot.form_factor === "wide");
    }
  }
});

test("the maskable icon is a separate square RGB asset used by both installed apps", async () => {
  const iconRoot = new URL("../public/brand/", import.meta.url);
  const ordinary = readFileSync(new URL("app-icon-512.png", iconRoot));
  const maskable = readFileSync(new URL("app-icon-maskable.png", iconRoot));
  assert.ok(!ordinary.equals(maskable));
  assert.equal(maskable.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.deepEqual([maskable.readUInt32BE(16), maskable.readUInt32BE(20), maskable[25]], [512, 512, 2]);
  for (const manifest of [await panelManifest(host.STORE_HOST), await customerRoute.GET().json()]) {
    assert.deepEqual(manifest.icons.find(icon => icon.purpose === "maskable"), {
      src: "/brand/app-icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable",
    });
  }
});
