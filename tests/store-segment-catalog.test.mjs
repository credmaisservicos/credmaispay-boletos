import assert from "node:assert/strict";
import test from "node:test";
import { cleanAttributes, matchesTireCatalog, tireCatalogFacts } from "../src/lib/store/niches.ts";

test("pneus preservam medida e aplicação comercial sem aceitar dados de uma venda", () => {
  const attrs = cleanAttributes("pneus", {
    medida_pneu: "205/55 R16", aro: "16", aplicacao: "Utilitários",
    indice_carga_velocidade: "91V", compatibilidade: "Frota leve",
  });
  assert.deepEqual(attrs, {
    medida_pneu: "205/55 R16", aro: "16", aplicacao: "Utilitários",
    indice_carga_velocidade: "91V", compatibilidade: "Frota leve",
  });
  assert.deepEqual(tireCatalogFacts(attrs), ["205/55 R16", "Utilitários", "91V"]);
  assert.equal(matchesTireCatalog(attrs, "20555r16", "Utilitários"), true);
  assert.equal(matchesTireCatalog(attrs, "195/55 R16", "Utilitários"), false);
  assert.equal(matchesTireCatalog(attrs, "205/55 R16", "Caminhões e ônibus"), false);
  assert.equal(matchesTireCatalog(null, "205/55 R16", ""), false);
  assert.equal(matchesTireCatalog(null, "", ""), true);
  assert.equal(matchesTireCatalog(attrs, "ari", ""), false);
  assert.equal(cleanAttributes("pneus", { placa: "ABC1D23" }), null);
});

test("óticas registram atributos comerciais e deixam de fora a receita individual", () => {
  assert.deepEqual(cleanAttributes("otica", {
    tipo: "Óculos completo", tipo_lente: "Multifocal", tratamentos: ["Antirreflexo"],
  }), { tipo: "Óculos completo", tipo_lente: "Multifocal", tratamentos: ["Antirreflexo"] });
  assert.equal(cleanAttributes("otica", { receita: "amostra", grau: "amostra", pupila: "amostra" }), null);
});
