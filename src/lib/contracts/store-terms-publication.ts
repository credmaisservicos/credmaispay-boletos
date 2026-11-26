import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { renderStoreTerms, STORE_TERMS_VARIABLES } from "./store-terms";

export const STORE_TERMS_FILES = {
  credenciamento: "01-contrato-credenciamento.md",
  condicoes_comerciais: "02-anexo-I-condicoes-comerciais.md",
  antecipacao: "03-anexo-II-antecipacao.md",
  conferencia_fraude: "04-anexo-III-conferencia-e-fraude.md",
  dados_pessoais: "05-anexo-IV-dados-pessoais.md",
  plataforma_api: "06-anexo-V-plataforma-e-api.md",
  b2b: "07-anexo-VI-venda-b2b.md",
  adesao_unidade: "08-termo-adesao-unidade.md",
  responsabilidade_acesso: "09-termo-responsabilidade-acesso.md",
  texto_tela_aceite: "10-texto-tela-aceite.md",
  aviso_alteracao: "11-aviso-alteracao.md",
  encerramento: "12-termo-encerramento.md",
} as const;

export type StoreTermsPackageDocument = { kind: string; title: string; body: string };
const versionPattern = /^[0-9]{1,6}\.[0-9]{1,6}(\.[0-9]{1,6})?$/;
const fixedCommercialValue = /(?:R\$\s*\d|\d+(?:[.,]\d+)?\s*(?:%|dias?\b|horas?\b|mes(?:es)?\b|anos?\b))/i;

export function prepareStoreTermsPackage(sources: Record<string, string>, version: string): StoreTermsPackageDocument[] {
  if (!versionPattern.test(version)) throw new Error("Versão inválida.");
  const schemaValues = Object.fromEntries(STORE_TERMS_VARIABLES.map(name => [name, "Variável"]));
  return Object.keys(STORE_TERMS_FILES).map(kind => {
    const source = sources[kind]?.replace(/\r\n/g, "\n");
    const title = source?.match(/^# (.+)$/m)?.[1];
    if (!source || !title || !/^Versão 1\.0 · Vigência \{\{documento\.vigencia\}\}$/m.test(source)) throw new Error("Documento incompleto.");
    if (fixedCommercialValue.test(source)) throw new Error("Valor comercial fixo no documento.");
    // Only the variable names are checked here. Release clearance requires their actual sources.
    renderStoreTerms(source, schemaValues);
    return { kind, title, body: source.replace(/^Versão 1\.0 · Vigência/m, `Versão ${version} · Vigência`) };
  });
}

export async function loadStoreTermsPackage(version: string) {
  const templates = await Promise.all(Object.entries(STORE_TERMS_FILES).map(async ([kind, file]) => [kind,
    await readFile(join(process.cwd(), "docs", "contratos", "lojas", file), "utf8"),
  ]));
  return prepareStoreTermsPackage(Object.fromEntries(templates), version);
}
