import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { PAYOUT_DISPUTE_LABEL } from "@/lib/store/advance-progress.mjs";
import { STORE_SEGMENTS } from "@/lib/store/registration";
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

export const storeTermsDocumentsSchema = z.array(z.object({ kind: z.string(), title: z.string(), body: z.string() }));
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

const valueSchema = z.string().nullable();
export const storeTermsSourceSchema = z.object({
  store_id: z.uuid(),
  representation_id: z.uuid().nullable(),
  source_sha256: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string(),
  kind: z.enum(["credenciamento", "adesao_unidade"]),
  segment: valueSchema,
  setup_cents: z.number().int().nonnegative(),
  monthly_cents: z.number().int().nonnegative(),
  commission_bps: z.number().int().min(0).max(10000),
  trial_days: z.number().int(),
  billing_start_on: z.iso.date(),
  setup_block_days: z.number().int().nonnegative(),
  approval_valid_days: z.number().int().positive(),
  hours_start: z.number().int().min(0).max(23),
  hours_end: z.number().int().min(1).max(24),
  hours_days: z.array(z.number().int().min(0).max(6)).min(1),
  b2b: z.boolean(),
  variables: z.record(z.string(), valueSchema),
});

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });
const dayList = new Intl.ListFormat("pt-BR");
const weekDays = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const days = (value: number) => `${value} ${value === 1 ? "dia" : "dias"}`;
const date = (value: string) => value.split("-").reverse().join("/");

export function storeTermsUnitVariables(unit: z.infer<typeof storeTermsSourceSchema>, effectiveOn: string) {
  const hours = (value: number) => `${String(value).padStart(2, "0")}h`;
  return {
    ...Object.fromEntries(Object.entries(unit.variables).flatMap(([key, value]) => value ? [[key, value]] : [])),
    "documento.vigencia": date(effectiveOn),
    "anexo1.segmento": unit.segment && Object.hasOwn(STORE_SEGMENTS, unit.segment) ? STORE_SEGMENTS[unit.segment] : unit.segment ?? undefined,
    "anexo1.adesao": money.format(unit.setup_cents / 100),
    "anexo1.mensalidade": money.format(unit.monthly_cents / 100),
    "anexo1.dias_gratis": `${days(unit.trial_days)} · cobranças a partir de ${date(unit.billing_start_on)}`,
    "anexo1.comissao": percent.format(unit.commission_bps / 10000),
    "anexo1.canal_contestacao": `Financeiro › Antecipações › ${PAYOUT_DISPUTE_LABEL}`,
    "anexo1.horario_analise": `${dayList.format([...new Set(unit.hours_days)].sort().map(day => weekDays[day]))}, das ${hours(unit.hours_start)} às ${hours(unit.hours_end)} (horário de Brasília)`,
    "anexo1.validade_aprovacao": days(unit.approval_valid_days),
    "anexo1.prazo_bloqueio_adesao": unit.setup_cents ? days(unit.setup_block_days) : "Isenta de Setup",
    "anexo1.b2b": unit.b2b ? "Habilitada" : "Indisponível",
  };
}

export function prepareStoreTermsUnit(documents: StoreTermsPackageDocument[], effectiveOn: string, unit: z.infer<typeof storeTermsSourceSchema>) {
  const templates = new Map(documents.map(document => [document.kind, document.body]));
  const variables = storeTermsUnitVariables(unit, effectiveOn);
  const kinds = [unit.kind, "antecipacao", "conferencia_fraude", "dados_pessoais", "plataforma_api"];
  if (unit.b2b) kinds.push("b2b");
  const render = (kind: string, extra = {}) => {
    const template = templates.get(kind);
    if (!template) throw new Error("Documento da unidade indisponível.");
    return renderStoreTerms(template, { ...variables, ...extra }).body;
  };
  return {
    store_id: unit.store_id,
    representation_id: unit.representation_id,
    source_sha256: unit.source_sha256,
    rendered_body: kinds.map(kind => render(kind)).join("\n\n"),
    commercial_annex: render("condicoes_comerciais"),
    acceptance_text: render("texto_tela_aceite", { "aceite.documentos_url": "#documentos-credenciamento" }),
  };
}
