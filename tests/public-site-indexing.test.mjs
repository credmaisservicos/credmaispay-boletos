import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const pages = ["/", "/crediario-digital", "/lojas", "/desenvolvedores", "/privacidade", "/termos"];
const origin = "https://credcompras.com";

test("the public sitemap lists only canonical informational pages", () => {
  const site = loadTs("src/lib/public-site.ts");
  const imports = { "@/lib/public-site": site };
  assert.deepEqual(loadTs("src/app/sitemap.ts", imports).default().map(entry => entry.url), pages.map(path => `${origin}${path}`));
  const robots = loadTs("src/app/robots.ts", imports).default();
  assert.equal(robots.sitemap, `${origin}/sitemap.xml`);
  for (const prefix of ["/api/", "/c/", "/enviar/", "/ficha/", "/identidade/", "/pagar/"]) {
    assert.ok(robots.rules.disallow.includes(prefix));
  }
});

test("public pages opt in to indexing while the root and demo opt out", () => {
  const site = loadTs("src/lib/public-site.ts");
  const imports = { "@/lib/public-site": site, "next/font/local": { default: () => ({ variable: "font" }) } };
  const root = loadTs("src/app/layout.tsx", imports).metadata;
  assert.equal(root.metadataBase.origin, origin);
  assert.deepEqual(root.robots, { index: false, follow: false });
  assert.equal(loadTs("src/app/demo/page.tsx", imports).metadata?.robots, undefined);
  for (const path of pages.slice(1)) {
    const { metadata } = loadTs(`src/app${path}/page.tsx`, imports);
    assert.deepEqual(metadata.robots, { index: true, follow: true });
    assert.equal(metadata.alternates.canonical, path);
  }
  const home = loadTs("src/app/public-home/page.tsx", imports).metadata;
  assert.deepEqual(home.robots, { index: true, follow: true });
  assert.equal(home.alternates.canonical, "/");
});

test("the production cutover can set a canonical origin for public pages", () => {
  const site = loadTs("src/lib/public-site.ts", {}, { PUBLIC_SITE_URL: "https://credcompras.com" });
  const imports = { "@/lib/public-site": site };
  const sitemap = loadTs("src/app/sitemap.ts", imports).default();
  const robots = loadTs("src/app/robots.ts", imports).default();
  assert.deepEqual(sitemap.map(entry => entry.url), pages.map(path => path === "/" ? "https://credcompras.com/" : `https://credcompras.com${path}`));
  assert.equal(robots.sitemap, "https://credcompras.com/sitemap.xml");
});
