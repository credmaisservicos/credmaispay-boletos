import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";
import * as progress from "../src/lib/store/advance-progress.mjs";

const terms = loadTs("src/lib/contracts/store-terms.ts");
const publication = loadTs("src/lib/contracts/store-terms-publication.ts", {
  "./store-terms": terms, zod: { z }, "@/lib/store/registration": { STORE_SEGMENTS: { pneus: "Loja de pneus" } },
  "@/lib/store/advance-progress.mjs": progress,
});

test("the publication package includes every signed template and replaces the draft version", () => {
  const sources = Object.fromEntries(Object.entries(publication.STORE_TERMS_FILES).map(([kind, filename]) => [kind,
    readFileSync(new URL(`../docs/contratos/lojas/${filename}`, import.meta.url), "utf8"),
  ]));
  const documents = publication.prepareStoreTermsPackage(sources, "2.1");
  assert.equal(documents.length, 12);
  assert.equal(documents[0].kind, "credenciamento");
  assert.match(documents[0].body, /Versão 2\.1 · Vigência \{\{documento\.vigencia\}\}/);
  assert.throws(() => publication.prepareStoreTermsPackage({ ...sources, b2b: "# Termo\n\nR$ 150" }, "2.1"));
  assert.throws(() => publication.prepareStoreTermsPackage({ ...sources, b2b: sources.b2b + "\n{{empresa.inexistente}}" }, "2.1"));
});

test("unit terms use the recorded fees, dates, masked Pix and applicable B2B documents", () => {
  const sources = Object.fromEntries(Object.entries(publication.STORE_TERMS_FILES).map(([kind, filename]) => [kind,
    readFileSync(new URL(`../docs/contratos/lojas/${filename}`, import.meta.url), "utf8"),
  ]));
  const documents = publication.prepareStoreTermsPackage(sources, "2.1");
  const unit = {
    store_id: "00000000-0000-4000-8000-000000000001", representation_id: "00000000-0000-4000-8000-000000000002",
    source_sha256: "a".repeat(64), name: "Loja QA", kind: "credenciamento", segment: "pneus",
    setup_cents: 0, monthly_cents: 12590, commission_bps: 525, trial_days: 20, billing_start_on: "2026-11-30",
    setup_block_days: 3, approval_valid_days: 2, hours_start: 9, hours_end: 18, hours_days: [1, 3, 5], b2b: true,
    variables: { "empresa.razao_social": "Credora QA", "empresa.cnpj": "CNPJ QA", "empresa.endereco": "Endereço da credora",
      "empresa.email_suporte": "suporte@example.invalid", "empresa.telefone_suporte": "Telefone QA",
      "loja.razao_social": "Loja & QA", "loja.documento": "Documento QA", "loja.endereco": "Endereço da loja",
      "responsavel.nome": "Pessoa QA", "responsavel.cpf_mascarado": "***.123.456-**", "unidade.nome": "Loja QA",
      "anexo1.pix_tipo": "CNPJ", "anexo1.pix_mascarado": "**.***.***/****-91", "anexo1.pix_titular": "Loja QA",
      "anexo1.prazo_antecipacao": "Prazo A", "anexo1.prazo_aviso_mudanca": "Prazo B",
      "anexo1.prazo_contestacao": "Prazo C", "anexo1.prazo_troca_pix": "Prazo D", "anexo1.prazo_aviso_devolucao": "Prazo E",
      "anexo1.prazo_devolucao_antecipacao": "Prazo F", "anexo1.prazo_sigilo": "Prazo G", "anexo1.prazo_encerramento": "Prazo H",
      "anexo1.prazo_consulta": "Prazo I", "anexo1.prazo_aviso_incidente": "Prazo J", "anexo1.prazo_aviso_api": "Prazo K",
      "anexo1.canal_contestacao": "Canal QA" },
  };
  const rendered = publication.prepareStoreTermsUnit(documents, "2026-11-28", unit);
  assert.match(rendered.commercial_annex, /R\$\s*0,00/);
  assert.match(rendered.commercial_annex, /R\$\s*125,90/);
  assert.match(rendered.commercial_annex, /Loja de pneus/);
  assert.match(rendered.commercial_annex, /5,25%/);
  assert.match(rendered.commercial_annex, /30\/11\/2026/);
  assert.match(rendered.commercial_annex, /segunda-feira, quarta-feira e sexta-feira/);
  assert.match(rendered.commercial_annex, /Financeiro › Antecipações › Contestar antecipação/);
  assert.match(rendered.rendered_body, /Financeiro › Antecipações › Contestar antecipação/);
  assert.match(rendered.rendered_body, /Anexo VI/);
  assert.doesNotMatch(publication.prepareStoreTermsUnit(documents, "2026-11-28", { ...unit, b2b: false }).rendered_body, /# Anexo VI/);
  const { ["anexo1.prazo_contestacao"]: missing, ...incomplete } = unit.variables;
  assert.ok(missing);
  assert.throws(() => publication.prepareStoreTermsUnit(documents, "2026-11-28", { ...unit, variables: incomplete }), /anexo1.prazo_contestacao/);
});
