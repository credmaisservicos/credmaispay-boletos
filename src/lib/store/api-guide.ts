import { API_DEPRECATION, API_DOCS_PATH, API_VERSION, apiOperations, buildApiOpenApi, webhookEventData, webhookExample } from "./api-openapi.ts";

import { publicSite } from "../public-site.ts";

export const API_PDF_PATH = `${API_DOCS_PATH}/guia.pdf`;
export const API_COLLECTION_PATH = `${API_DOCS_PATH}/colecao.json`;

export const apiGuideSections = [
  { title: "Autenticação e ambiente", paragraphs: [
    "Em Configurações › Integrações, o responsável da unidade confirma o código de segurança e cria uma chave com os escopos necessários. O segredo aparece uma vez. Guarde em um cofre e envie Authorization: Bearer seguido da chave.",
    `Endereço: ${publicSite.origin}/api/v1. Teste a chave com GET /api/v1/catalogo?desde=2020-01-01T00:00:00-03:00. Uma chave revogada deixa de funcionar na hora.`,
  ] },
  { title: "Limites, datas e valores", paragraphs: [
    "Limites: 60 chamadas por minuto por chave, 120 por minuto por origem e 10.000 por dia por unidade. Ao receber 429, aguarde os segundos de Retry-After.",
    "Envie datas ISO 8601 com fuso e valores em centavos inteiros. Nas listagens, mantenha os filtros e envie next_cursor como cursor na chamada seguinte. A paginação termina quando esse valor for nulo.",
  ] },
  { title: "Importações e idempotência", paragraphs: [
    "Envie JSON com um objeto ou uma lista de até 500 registros. Informe Idempotency-Key em cada POST. Para repetir uma tentativa em até 24 horas, envie a mesma chave e o mesmo conteúdo. Com conteúdo diferente, a resposta é 409.",
    "Na importação PF, confirme a base legal em X-Legal-Basis-Confirmed. A resposta traz os totais e o número das linhas rejeitadas, com os códigos de erro.",
  ] },
  { title: "Erros e versões", paragraphs: [
    "Os erros usam application/problem+json com status e code. Em caso de 401, confira a credencial. Em caso de 403, confira o escopo com o responsável. Em caso de 503, confirme se o ambiente está habilitado.",
    API_DEPRECATION,
    `Histórico da versão ${API_VERSION}. Listagens de catálogo, cadastros e parcelas e sete tipos de webhook. Consulte o OpenAPI para ver os formatos.`,
  ] },
] as const;

export const webhookGuide = {
  paragraphs: [
    "Em Configurações › Integrações, confirme o endereço HTTPS público na porta 443 com a verificação em duas etapas. Guarde o segredo de assinatura em um cofre. O painel o mostra uma vez. Clientes e documentos não entram no corpo do webhook.",
    "Leia X-CredMaisPay-Signature no formato t=<segundos Unix>,v1=<hexadecimal>. Calcule HMAC-SHA256 de t + '.' + corpo UTF-8 original. Use o segredo como texto UTF-8 e compare em tempo constante. Rejeite assinaturas antigas ou inválidas antes de usar o JSON.",
    "Use o id do evento para ignorar duplicatas. Responda com HTTP 2xx após gravar o recebimento. As tentativas automáticas usam espera crescente por até 24 horas. O histórico permite reenviar falhas com o mesmo id.",
    "Sincronização: chame a listagem com alterados_desde e repita com next_cursor enquanto has_more for verdadeiro. Guarde o último next_cursor e use-o na próxima rodada com a mesma data. Alterações aparecem após 1 minuto. Cadastros arquivados vêm com archived verdadeiro e produtos desativados com active falso.",
    "Solicitações: envie ao cliente o link /ficha/<slug>?ref=<origem> da unidade (ref: até 40 caracteres a-z, 0-9, - ou _). A análise é humana. A venda nasce do aceite do contrato e os boletos saem automaticamente.",
  ],
  types: Object.keys(webhookEventData),
  example: webhookExample("solicitacao.aprovada"),
  verification: `import { createHmac, timingSafeEqual } from "node:crypto";

export function validSignature(header, rawBody, signingSecret) {
  const match = /^t=(\\d{1,12}),v1=([a-f0-9]{64})$/.exec(header ?? "");
  if (!match || Math.abs(Date.now() / 1000 - Number(match[1])) > 300) return false;
  const expected = createHmac("sha256", signingSecret)
    .update(match[1] + ".").update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(match[2], "hex"));
}`,
};

export function apiExample(operation: (typeof apiOperations)[number]) {
  const headers = operation.parameters.filter(parameter => parameter.in === "header" && parameter.example)
    .map(parameter => [parameter.name, parameter.example!] as const);
  const query = new URLSearchParams(operation.parameters.flatMap(parameter => parameter.in === "query" && parameter.example ? [[parameter.name, parameter.example]] : []));
  const base = operation.path.replace(/\{([^}]+)\}/g, (_match, key: string) => encodeURIComponent(operation.parameters.find(parameter => parameter.name === key)?.example ?? ""));
  const path = `${base}${query.size ? `?${query}` : ""}`;
  const method = operation.method.toUpperCase();
  const args = [`curl --request ${method} "$BASE_URL${path}"`, '  --header "Authorization: Bearer $API_KEY"',
    ...headers.map(([key, value]) => `  --header '${key}: ${value}'`)];
  const body = operation.bodyExample ? JSON.stringify(operation.bodyExample) : null;
  if (body) args.push("  --header 'Content-Type: application/json'", `  --data '${body}'`);
  const jsHeaders = ["    Authorization: `Bearer ${apiKey}`", ...headers.map(([key, value]) => `    ${JSON.stringify(key)}: ${JSON.stringify(value)}`)];
  if (body) jsHeaders.push('    "Content-Type": "application/json"');
  const javascript = [`const reply = await fetch(new URL(${JSON.stringify(path)}, baseUrl), {`, `  method: "${method}",`,
    "  headers: {", jsHeaders.join(",\n"), "  },", ...(body ? [`  body: JSON.stringify(${body}),`] : []), "})", "const data = await reply.json()"];
  return { path, method, headers, body, curl: args.join(" \\\n"), javascript: javascript.join("\n") };
}

export function apiGuidePdfContent() {
  return {
    body: apiGuideSections.flatMap(section => [section.title, ...section.paragraphs]).join("\n\n"),
    sections: [...apiOperations.map((operation, index) => {
      const example = apiExample(operation);
      return [`${index + 1}. ${operation.name.toUpperCase()}`, `${example.method} ${operation.path} · ${operation.scope}`, operation.description,
        `curl\n${example.curl}`, `JavaScript\n${example.javascript}`, `Resposta de exemplo\n${JSON.stringify(operation.responseExample, null, 2)}`].join("\n\n");
    }), ["WEBHOOKS DE SAÍDA", ...webhookGuide.paragraphs, webhookGuide.types.join(" · "), JSON.stringify(webhookGuide.example, null, 2),
      "Verificação em JavaScript", webhookGuide.verification].join("\n\n")],
  };
}

export function buildApiCollection() {
  const spec = buildApiOpenApi();
  return {
    info: { name: `CredMaisPay API ${spec.info.version}`, description: "Use apenas o ambiente autorizado e credenciais da unidade.",
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
    variable: [{ key: "baseUrl", value: spec.servers[0].url }, { key: "apiKey", value: "" }],
    auth: { type: "bearer", bearer: [{ key: "token", value: "{{apiKey}}", type: "string" }] },
    item: apiOperations.map(operation => {
      const example = apiExample(operation);
      const header = example.headers.map(([key, value]) => ({ key, value }));
      if (example.body) header.push({ key: "Content-Type", value: "application/json" });
      return { name: operation.name, request: { method: example.method, url: `{{baseUrl}}${example.path}`,
        description: `${operation.description} Escopo ${operation.scope}.`, header,
        ...(example.body ? { body: { mode: "raw", raw: example.body, options: { raw: { language: "json" } } } } : {}) },
      response: [{ name: "Operação concluída", status: "OK", code: 200, header: [{ key: "Content-Type", value: "application/json" }],
        body: JSON.stringify(operation.responseExample, null, 2) }] };
    }),
  };
}
