import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);

test("the privacy page explains document and selfie processing, credit review and customer rights", async () => {
  const { default: PrivacyPage } = loadTs("src/app/privacidade/page.tsx", {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "next/link": { default: "Link" },
    "next/server": { connection: async () => {} },
    "@/lib/public-site": loadTs("src/lib/public-site.ts"),
    "@/components/legal-page": { LegalPage: "LegalPage", loadLegalInfo: async () => ({}), companyLine: () => "CredCompras", contactLine: () => "Canal QA" },
  });
  const contents = JSON.stringify(await PrivacyPage());
  for (const fragment of ["Dados biométricos", "RG ou CNH", "regra de aprovação automática", "consulta a bureaus", "Transferência internacional", "Cookies e armazenamento", "/excluir-conta", "Canal QA"]) {
    assert.ok(contents.includes(fragment), fragment);
  }
  assert.doesNotMatch(contents, /casos simples podem|sem uso dos dados para treinar modelos|respondemos em até 15 dias/i);
});
