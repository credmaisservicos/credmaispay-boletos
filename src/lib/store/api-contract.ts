import { z } from "zod";
import { validCpf } from "../validation/cpf.ts";

// Explicit control ranges keep the pattern portable across API schema validators.
export const sku = z.string().trim().min(1).max(60).regex(/^[^\u0000-\u001f\u007f-\u009f]+$/);
export const cpf = z.string().regex(/^\d{11}$/).refine(validCpf);
export const protocol = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
export const instant = z.iso.datetime({ offset: true });
export const limitParam = z.string().regex(/^(?:[1-9][0-9]?|100)$/);
export const cursorParam = z.string().regex(/^[A-Za-z0-9_-]{1,256}$/);
export const modeParam = z.enum(["fill_missing", "overwrite"]);
export const idempotencyParam = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
export const legalBasisParam = z.literal("true");

const money = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const position = z.object({ created_at: instant, id: z.uuid() });
export const product = z.object({ id: z.uuid(), name: z.string(), sku: z.string(), brand: z.string().nullable(), barcode: z.string().nullable(),
  price_cents: money, active: z.boolean() });
export const lookup = {
  clientes: { field: cpf, data: z.object({ id: z.uuid(), full_name: z.string(), phone: z.string(), email: z.string().nullable(), updated_at: instant }) },
  solicitacoes: { field: protocol, data: z.object({ protocol, status: z.string(), submitted_at: instant, updated_at: instant }) },
};
export const pages = {
  vendas: z.array(z.object({ ...position.shape, status: z.string(), protocol, sale_amount_cents: money, updated_at: instant.optional() })),
  antecipacoes: z.array(z.object({ ...position.shape, status: z.string(), sale_id: z.uuid(), completed_at: instant.nullable(),
    amount_cents: money, commission_cents: money, gross_cents: money, updated_at: instant.optional() })),
  produtos: z.array(z.object({ ...position.shape, name: z.string(), sku: z.string().nullable(), brand: z.string().nullable(),
    barcode: z.string().nullable(), price_cents: money, kind: z.enum(["product", "service"]), stock_qty: z.number().int().nullable(), active: z.boolean(),
    updated_at: instant })),
  clientes: z.array(z.object({ ...position.shape, cpf: z.string(), full_name: z.string(), phone: z.string(), email: z.string().nullable(),
    updated_at: instant, archived: z.boolean().optional() })),
  parcelas: z.array(z.object({ ...position.shape, sale_id: z.uuid(), number: z.number().int().positive(), due_on: z.iso.date(),
    amount_cents: money, status: z.string(), paid_at: instant.nullable(), overdue: z.boolean(), boleto_url: z.string().nullable(),
    digitable_line: z.string().nullable(), updated_at: instant.optional() })),
};
export const paginated = (resource: keyof typeof pages) => z.object({ data: pages[resource], next_cursor: cursorParam.nullable(),
  has_more: z.boolean().optional() });

const row = z.record(z.string(), z.unknown());
export const importBody = z.union([row, z.array(row).min(1).max(500)]);
const count = z.number().int().nonnegative().max(500);
export const importResult = z.object({ import_id: z.uuid(), created: count, updated: count, skipped: count, rejected: count,
  errors: z.array(z.object({ row: z.number().int().positive(), codes: z.array(z.string()) })).max(500) });
export const imported = z.object({ status: z.literal("completed"), replayed: z.boolean(), result: importResult });
export const apiProblems = {
  invalid_key: { status: 401, title: "Chave de API ausente ou inválida" },
  insufficient_scope: { status: 403, title: "A chave não autoriza esta operação" },
  rate_limit: { status: 429, title: "Limite de requisições atingido" },
  api_unavailable: { status: 503, title: "API indisponível" },
  invalid_query: { status: 400, title: "Parâmetros inválidos" },
  product_not_found: { status: 404, title: "Produto não encontrado" },
  resource_not_found: { status: 404, title: "Registro não encontrado" },
  idempotency_key_required: { status: 400, title: "Informe um Idempotency-Key válido" },
  idempotency_conflict: { status: 409, title: "A chave de idempotência já foi usada para outro conteúdo" },
  import_outdated: { status: 409, title: "Os registros mudaram durante a importação" },
  legal_basis_required: { status: 400, title: "Confirme a base legal da importação de clientes" },
  invalid_body: { status: 400, title: "Dados de importação inválidos" },
  body_too_large: { status: 413, title: "Arquivo de importação excede o limite" },
  media_type: { status: 415, title: "Envie os dados como application/json" },
} as const;
export const problemDetails = z.object({ type: z.string(), title: z.string(), status: z.number().int(), code: z.enum(Object.keys(apiProblems)) });
