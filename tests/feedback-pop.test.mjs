import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { isResultQuery } = loadTs("src/components/erp/feedback-pop.tsx", {
  "next/navigation": { usePathname: () => "/", useSearchParams: () => new URLSearchParams() },
  "./feedback-pop.css": {},
});

test("result pops appear for action results and never for filters or pages", () => {
  for (const search of ["salvo=1", "erro=baixa", "q=ana&baixa=1", "cobranca=enviada&via=WhatsApp", "atribuida=2", "filtro_salvo=ok"]) assert.equal(isResultQuery(search), true, search);
  for (const search of ["", "q=ana", "filtro=vencidas&pagina=2", "loja=abc&dia=2026-12-17", "sel=1#parcela"]) assert.equal(isResultQuery(search), false, search);
});
