import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";

const source = (path) => readSource(new URL(`../src/${path}`, import.meta.url));

test("lojas permite localizar CNPJ existente antes do cadastro", () => {
  const directory = source("app/operador/lojas/page.tsx");
  const helper = source("lib/operator/store-directory.mjs");
  assert.match(helper, /normalizeStoreDocumentSearch/);
  assert.match(directory, /normalizeStoreDocumentSearch\(search\)/);
  assert.match(directory, /normalizeStoreDocumentSearch\(store\.cnpj\)/);
  assert.match(source("app/operador/lojas/nova/page.tsx"), /Pesquise o CNPJ na lista de lojas antes de criar/);
});

test("cadastro direto e fila de parceiro seguem caminhos visivelmente distintos", () => {
  assert.match(source("app/operador/lojas/nova/page.tsx"), /Cadastrar loja/);
  const queue = source("app/operador/lojas/cadastros/signup-data.ts");
  assert.match(queue, /Link de cadastro/);
  assert.match(queue, /Unidade adicional/);
});

test("cancelamento mostra contrato, entrada, parcelas, pagamentos e estorno pendente", () => {
  const page = source("app/operador/cancelamentos/page.tsx");
  for (const text of ["sale_contracts", "entry_status", "installments", "paid_amount_cents", "estorno permanece pendente"]) assert.match(page, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), text);
  assert.match(page, /impacto financeiro/i);
  assert.match(page, /CONTRACT_STATUS_LABELS/);
  assert.match(page, /ENTRY_STATUS_LABELS/);
  assert.match(page, /INSTALLMENT_LABELS/);
  assert.match(page, /eq\("sale_id", selected\.sale_id\)/);
  assert.doesNotMatch(page, /\.in\("sale_id", saleIds\)/);
  assert.match(page, /Situação não reconhecida/);
  assert.match(page, /Confirmo o cancelamento/);
});

test("Envios preserva resultados distintos e expõe a última tentativa por canal", () => {
  const page = source("app/operador/entregas/page.tsx");
  assert.match(page, /channel_outcomes/);
  assert.match(page, /Última tentativa por canal/);
  assert.match(page, /row\.status === "unknown"/);
  assert.match(page, /Conferir e liberar/);
});

test("suporte mantém filtros de origem, histórico e confirmação de encerramento", () => {
  const inbox = source("app/operador/suporte/operator-support-inbox.tsx");
  const thread = source("components/support.tsx");
  assert.match(inbox, /supportListQuery/);
  assert.match(inbox, /retorno: returnQuery/);
  assert.match(thread, /Histórico do chamado/);
  assert.match(thread, /Confirmo que o assunto foi resolvido/);
  assert.match(thread, /Reabrir conversa/);
});

test("CPF e anexos de clientes continuam protegidos", () => {
  const customers = source("app/operador/clientes/page.tsx");
  const requests = source("app/operador/atendimentos/requests-view.tsx");
  assert.match(customers, /maskedCpf/);
  assert.match(customers, /digits\.slice\(-2\)/);
  assert.match(requests, /\/api\/operador\/anexo\//);
});

test("saúde das lojas informa período e fonte sem transformar indicador em bloqueio", () => {
  const page = source("app/operador/saude-lojas/page.tsx");
  assert.match(page, /p_days/);
  assert.match(page, /periodo/);
  assert.match(page, /stores_health/);
  assert.match(page, /N\u00e3o foi poss\u00edvel calcular/);
});

test("indicações ficam separadas de aprovação de crédito e comissão", () => {
  const page = source("app/operador/indicacoes/page.tsx");
  assert.match(page, /benefício/);
  assert.match(page, /qualificada/);
  assert.doesNotMatch(page, /review_application|approve_application|credit_approval/);
  assert.match(source("app/operador/rua/page.tsx"), /recoveryLabels/);
});

test("WhatsApp exibe estado e erro sem expor credenciais", () => {
  const page = source("app/operador/whatsapp/page.tsx");
  assert.match(page, /connection|conexão/i);
  assert.match(page, /erro|error/i);
  assert.doesNotMatch(page, /SUPABASE_SERVICE_ROLE|SUPABASE_SECRET_KEY/);
});
