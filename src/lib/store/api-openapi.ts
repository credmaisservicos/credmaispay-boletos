import { z } from "zod";
import { apiProblems, cursorParam, idempotencyParam, importBody, importResult, instant, legalBasisParam, limitParam,
  lookup, modeParam, paginated, problemDetails, product, sku } from "./api-contract.ts";

export const API_VERSION = "1.1.0";
export const API_DOCS_PATH = "/desenvolvedores";
export const API_ORIGIN = new URL(process.env.PUBLIC_API_URL || "https://api.credcompras.com").origin;
export const API_BASE_URL = `${API_ORIGIN.replace(/\/+$/, "")}/api/v1`;
export const API_CONTRACT_PATH = `${API_BASE_URL}/openapi.json`;
export const API_DEPRECATION = "Mudanças incompatíveis usam uma nova versão na URL. Um aviso de descontinuação informa a data com pelo menos 90 dias de antecedência.";

type Parameter = { name: string; in: "header" | "query" | "path"; required: boolean; schema: z.ZodType; example?: string; description?: string };
type Operation = { id: string; method: "get" | "post"; path: string; name: string; scope: string; description: string;
  parameters: Parameter[]; schema: z.ZodType; responseExample: object; bodyExample?: object; errors: (keyof typeof apiProblems)[] };
const param = (name: string, location: Parameter["in"], schema: z.ZodType, required: boolean, example?: string, description?: string) =>
  ({ name, in: location, schema, required, example, description });
const unitId = "01000000-0000-4000-8000-000000000001";
const productId = "01000000-0000-4000-8000-000000000002";
const exampleDate = "2026-11-22T10:15:00-03:00";
const saleId = "01000000-0000-4000-8000-000000000003";
const exampleProtocol = "CMP-2026-000001";
const standardErrors = ["invalid_key", "insufficient_scope", "rate_limit", "api_unavailable"] as const;
const listParams = [param("desde", "query", instant, false, "2026-11-01T00:00:00-03:00", "Registros criados desde a data, do mais novo ao mais antigo. Informe desde ou alterados_desde."),
  param("alterados_desde", "query", instant, false, undefined, "Sincronização: registros criados ou alterados desde a data, do mais antigo ao mais novo. Guarde o next_cursor e envie-o na próxima chamada com a mesma data; com has_more falso, já está em dia."),
  param("limite", "query", limitParam, false, "50", "Até 100 registros. O padrão é 50."), param("cursor", "query", cursorParam, false)];
const writeParams = [param("Idempotency-Key", "header", idempotencyParam, true, "importacao-qa-001"),
  param("modo", "query", modeParam, false, "fill_missing", "Completar campos vazios é o padrão. Para sobrescrever os campos informados, use overwrite.")];
const writeErrors = ["idempotency_key_required", "idempotency_conflict", "import_outdated", "invalid_query", "invalid_body", "body_too_large", "media_type"] as const;
const importExample = { import_id: unitId, created: 1, updated: 0, skipped: 0, rejected: 0, errors: [] };
const application = { application_id: productId, protocol: exampleProtocol };
export const webhookEventData = {
  "solicitacao.aprovada": application,
  "solicitacao.recusada": application,
  "contrato.aceito": { sale_id: saleId },
  "parcela.paga": { sale_id: saleId, installment_id: productId },
  "parcela.vencida": { sale_id: saleId, installment_id: productId },
  "boleto.emitido": { sale_id: saleId, installment_id: productId },
  "antecipacao.enviada": { sale_id: saleId, advance_id: productId },
} as const;

export function webhookExample(type: keyof typeof webhookEventData) {
  return { id: "01000000-0000-4000-8000-000000000004", type, unit_id: unitId, created_at: exampleDate, data: webhookEventData[type] };
}

export const apiOperations: Operation[] = [
  { id: "getProduct", method: "get", path: "/api/v1/produtos", name: "Consultar produto", scope: "produtos:ler",
    description: "Busca o SKU exato da unidade, sem diferenciar maiúsculas e minúsculas.", parameters: [param("sku", "query", sku, true, "0001")],
    schema: product, responseExample: { id: productId, name: "Pneu de exemplo", sku: "0001", brand: null, barcode: null, price_cents: 24900, active: true },
    errors: ["invalid_query", "product_not_found"] },
  { id: "importProducts", method: "post", path: "/api/v1/produtos", name: "Importar produtos", scope: "produtos:gravar",
    description: "Importa produtos ou serviços (lote de até 500): name, sku, brand, barcode, description, price_cents, cost_cents, kind.",
    parameters: writeParams, schema: importResult, bodyExample: { name: "Pneu de exemplo", sku: "0001", price_cents: 24900 },
    responseExample: importExample, errors: [...writeErrors] },
  { id: "listProducts", method: "get", path: "/api/v1/catalogo", name: "Listar catálogo", scope: "produtos:ler",
    description: "Lista produtos e serviços desde a data informada. stock_qty é nulo sem controle de estoque.",
    parameters: listParams, schema: paginated("produtos"), responseExample: { data: [{ id: productId, created_at: exampleDate, updated_at: exampleDate,
      name: "Pneu de exemplo", sku: "0001", brand: null, barcode: null, price_cents: 24900, kind: "product", stock_qty: 12, active: true }], next_cursor: null },
    errors: ["invalid_query"] },
  { id: "getCustomer", method: "get", path: "/api/v1/clientes/{cpf}", name: "Consultar cadastro PF", scope: "clientes:ler",
    description: "Busca um cadastro da unidade com CPF válido de 11 dígitos. Exclua o CPF do endereço nos logs da integração.",
    parameters: [param("cpf", "path", lookup.clientes.field, true, "19100000191")], schema: lookup.clientes.data,
    responseExample: { id: unitId, full_name: "Cliente de exemplo", phone: "11900000000", email: null, updated_at: exampleDate },
    errors: ["invalid_query", "resource_not_found"] },
  { id: "listCustomers", method: "get", path: "/api/v1/clientes", name: "Listar cadastros PF", scope: "clientes:ler",
    description: "Lista os cadastros ativos da unidade criados desde a data informada, com CPF para conciliar com o seu sistema. Use next_cursor para a próxima página.",
    parameters: listParams, schema: paginated("clientes"), responseExample: { data: [{ id: unitId, created_at: exampleDate, updated_at: exampleDate,
      cpf: "19100000191", full_name: "Cliente de exemplo", phone: "11900000000", email: null }], next_cursor: null }, errors: ["invalid_query"] },
  { id: "importCustomers", method: "post", path: "/api/v1/clientes", name: "Importar cadastros PF", scope: "clientes:gravar",
    description: "Importa um cadastro ou lote de até 500. Novos cadastros exigem cpf, full_name e phone. E-mail é opcional. Envie a confirmação de base legal.",
    parameters: [...writeParams, param("X-Legal-Basis-Confirmed", "header", legalBasisParam, true, "true")], schema: importResult,
    bodyExample: { cpf: "19100000191", full_name: "Cliente de exemplo", phone: "11900000000" }, responseExample: importExample,
    errors: [...writeErrors, "legal_basis_required"] },
  { id: "getApplication", method: "get", path: "/api/v1/solicitacoes/{protocolo}", name: "Consultar andamento de solicitação", scope: "solicitacoes:ler",
    description: "Retorna andamento de uma solicitação enviada pela unidade. O resultado exclui ficha, documentos e pareceres.",
    parameters: [param("protocolo", "path", lookup.solicitacoes.field, true, exampleProtocol)], schema: lookup.solicitacoes.data,
    responseExample: { protocol: exampleProtocol, status: "submitted", submitted_at: exampleDate, updated_at: exampleDate },
    errors: ["invalid_query", "resource_not_found"] },
  { id: "listSales", method: "get", path: "/api/v1/vendas", name: "Listar vendas", scope: "vendas:ler",
    description: "Lista o resumo das vendas da unidade a partir de desde. Use next_cursor para a próxima página.", parameters: listParams,
    schema: paginated("vendas"), responseExample: { data: [{ id: saleId, status: "active", created_at: exampleDate,
      protocol: exampleProtocol, sale_amount_cents: 24900 }], next_cursor: null }, errors: ["invalid_query"] },
  { id: "listInstallments", method: "get", path: "/api/v1/parcelas", name: "Listar parcelas e pagamentos", scope: "parcelas:ler",
    description: "Lista parcelas com vencimento, situação, pagamento, atraso (overdue) e boleto.",
    parameters: listParams, schema: paginated("parcelas"), responseExample: { data: [{ id: productId, sale_id: saleId,
      number: 1, due_on: "2026-12-10", amount_cents: 4150, status: "sent", paid_at: null, overdue: false,
      boleto_url: null, digitable_line: null, created_at: exampleDate }],
      next_cursor: null }, errors: ["invalid_query"] },
  { id: "listAdvances", method: "get", path: "/api/v1/antecipacoes", name: "Listar antecipações", scope: "antecipacoes:ler",
    description: "Lista antecipações geradas desde a data informada, com valor bruto, comissão e valor líquido.", parameters: listParams,
    schema: paginated("antecipacoes"), responseExample: { data: [{ id: unitId, sale_id: saleId, status: "pending", created_at: exampleDate,
      completed_at: null, gross_cents: 24900, commission_cents: 1245, amount_cents: 23655 }], next_cursor: null }, errors: ["invalid_query"] },
];

function jsonSchema(schema: z.ZodType, io: "input" | "output") {
  const result = z.toJSONSchema(schema, { io });
  delete result.$schema;
  return result;
}

function problemResponses(codes: readonly (keyof typeof apiProblems)[]) {
  const groups = new Map<number, Array<{ code: keyof typeof apiProblems; title: string }>>();
  for (const code of codes) {
    const { status, title } = apiProblems[code];
    groups.set(status, [...(groups.get(status) ?? []), { code, title }]);
  }
  return Object.fromEntries([...groups].map(([status, problems]) => [status, {
    description: problems.map(problem => problem.title).join(". "),
    ...(status === 429 ? { headers: { "Retry-After": { description: "Segundos até uma nova tentativa", schema: { type: "integer" } } } } : {}),
    ...(status === 401 ? { headers: { "WWW-Authenticate": { schema: { type: "string" }, example: 'Bearer realm="CredMaisPay API"' } } } : {}),
    content: { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" },
      examples: Object.fromEntries(problems.map(({ code, title }) => [code, { value: { type: `urn:credmaispay:api:${code}`, status, code, title } }])) } },
  }]));
}

export function buildApiOpenApi() {
  const paths: Record<string, Record<string, object>> = {};
  for (const operation of apiOperations) {
    const methods = paths[operation.path] ??= {};
    methods[operation.method] = { operationId: operation.id, summary: operation.name, description: operation.description,
      "x-required-scope": operation.scope,
      parameters: operation.parameters.map(param => ({ ...param, schema: jsonSchema(param.schema, "input") })),
      ...(operation.bodyExample ? { requestBody: { required: true, content: { "application/json": { schema: jsonSchema(importBody, "input"), example: operation.bodyExample } } } } : {}),
      responses: { "200": { description: "Operação concluída", content: { "application/json": { schema: jsonSchema(operation.schema, "output"), example: operation.responseExample } },
        ...(operation.method === "post" ? { headers: { "Idempotency-Replayed": { description: "Presente quando o resultado original é repetido", schema: { type: "string", const: "true" } } } } : {}) },
      ...problemResponses([...standardErrors, ...operation.errors]) } };
  }
  const webhooks = Object.fromEntries((Object.keys(webhookEventData) as (keyof typeof webhookEventData)[]).map(type => {
    const example = webhookExample(type);
    const details = z.object(Object.fromEntries(Object.keys(example.data).map(key => [key, key === "protocol" ? z.string() : z.uuid()])));
    const schema = z.object({ id: z.uuid(), type: z.literal(type), unit_id: z.uuid(), created_at: instant, data: details });
    return [type, { post: { summary: type, security: [{ webhookSignature: [] }],
      requestBody: { required: true, content: { "application/json": { schema: jsonSchema(schema, "input"), example } } },
      responses: { "2XX": { description: "Evento recebido" }, default: { description: "O evento não foi recebido. Consulte o histórico de entregas." } },
    } }];
  }));
  return { openapi: "3.1.0", info: { title: "API CredMaisPay", version: API_VERSION, description: "Integração por unidade: produtos, serviços, cadastros, parcelas e webhooks." },
    servers: [{ url: API_ORIGIN, description: "Produção (chaves cmp_live_)" }],
    security: [{ storeBearer: [] }], components: { securitySchemes: { storeBearer: { type: "http", scheme: "bearer" },
      webhookSignature: { type: "apiKey", in: "header", name: "X-CredMaisPay-Signature", description: "HMAC-SHA256 sobre o carimbo de tempo em segundos, um ponto e o corpo UTF-8 original." } },
      schemas: { ProblemDetails: jsonSchema(problemDetails, "output") } }, paths, webhooks, "x-deprecation-policy": API_DEPRECATION };
}
