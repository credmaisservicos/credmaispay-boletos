import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import test from "node:test";
import { START_HERE, TUTORIAL_GUIDES, TUTORIAL_SECTIONS, guideForPath, guideMatches } from "../src/lib/store/tutorial.ts";

const app = new URL("../src/app/", import.meta.url);
const isRoute = path => ["page.tsx", "route.ts"].some(file => existsSync(new URL(`.${path}/${file}`, app)));
const slugs = TUTORIAL_GUIDES.map(guide => guide.slug);
// Old links that only redirect to another screen.
const REDIRECTS = new Set(["/loja/recebiveis"]);

function storePages(dir = "loja") {
  return readdirSync(new URL(dir, app), { withFileTypes: true }).filter(entry => entry.isDirectory() && !entry.name.startsWith("["))
    .flatMap(entry => [`${dir}/${entry.name}`, ...storePages(`${dir}/${entry.name}`)]).filter(path => existsSync(new URL(`${path}/page.tsx`, app)));
}

test("tutorial slugs are unique and every reference points to a guide", () => {
  assert.equal(new Set(slugs).size, slugs.length);
  for (const slug of [...START_HERE, ...TUTORIAL_GUIDES.flatMap(guide => guide.related ?? [])]) assert.ok(slugs.includes(slug), `unknown guide ${slug}`);
  assert.equal(new Set(TUTORIAL_SECTIONS.map(section => section.id)).size, TUTORIAL_SECTIONS.length);
});

test("every tutorial link opens an existing store route", () => {
  for (const guide of TUTORIAL_GUIDES) {
    assert.ok(guide.steps.length > 0 && guide.links.length > 0, `${guide.slug} needs steps and links`);
    for (const { href } of guide.links) {
      const path = href.split(/[?#]/)[0];
      assert.ok(path.startsWith("/loja") && isRoute(path), `${guide.slug}: ${href}`);
    }
  }
});

test("every store screen is covered by at least one guide", () => {
  const linked = new Set(TUTORIAL_GUIDES.flatMap(guide => guide.links.map(link => link.href.split(/[?#]/)[0])));
  const missing = storePages().map(path => `/${path}`).filter(path => path !== "/loja/tutorial" && !REDIRECTS.has(path) && !linked.has(path));
  assert.deepEqual(missing, []);
});

test("search ignores accents and needs every word", () => {
  const guide = TUTORIAL_GUIDES.find(item => item.slug === "recebimentos");
  assert.ok(guide);
  assert.ok(guideMatches(guide, "ANTECIPACAO pix"));
  assert.ok(!guideMatches(guide, "antecipação palavra-que-nao-existe"));
  assert.ok(guideMatches(guide, "  "));
});

test("help button opens the guide of the current screen", () => {
  assert.equal(guideForPath("/loja")?.slug, "tela-inicial");
  assert.equal(guideForPath("/loja/repasses")?.slug, "recebimentos");
  assert.equal(guideForPath("/loja/caixa/")?.slug, "movimento-do-dia");
  assert.equal(guideForPath("/loja/clientes/0b8f6c1e-0000-4000-8000-000000000000")?.slug, "lista-de-clientes");
  assert.equal(guideForPath("/loja/solicitacoes/abc/venda?x=1")?.slug, "acompanhar-solicitacao");
  // No guide for the screen or a parent: the caller falls back to the index (never the home guide).
  assert.equal(guideForPath("/loja/tela-que-nao-existe"), undefined);
  assert.equal(guideForPath("/operador/fila"), undefined);
  assert.equal(guideForPath("https://exemplo.com/loja"), undefined);
});
