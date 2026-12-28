import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";

const page = readSource("src/app/recesso/page.tsx");
const styles = readSource("src/app/recesso/recesso.module.css");

test("year-end screen replaces Christmas copy with the 2027 celebration", () => {
  assert.match(page, /FESTA DE FIM DE ANO/);
  assert.match(page, /SISTEMA EM MANUTENÇÃO/);
  assert.match(page, /Feliz Ano Novo/);
  assert.match(page, /De 2026 para 2027/);
  assert.match(page, /2026/);
  assert.match(page, /2027/);
  assert.match(page, /2 de janeiro de 2027, às 00h/);
  assert.doesNotMatch(page, /Feliz Natal|Papai Noel|27 de dezembro/);
});

test("decorative fireworks are hidden from assistive technology and respect reduced motion", () => {
  assert.match(page, /className=\{styles\.fireworks\} aria-hidden="true"/);
  assert.match(styles, /@keyframes firework-burst/);
  assert.match(styles, /@keyframes year-arrive/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?animation: none/);
  assert.match(styles, /@media \(max-width: 480px\)/);
});
