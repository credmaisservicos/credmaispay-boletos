import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";

const source = (path) => readSource(new URL(`../src/${path}`, import.meta.url));

test("relatórios mostram erro sem transformar leitura indisponível em zero", () => {
  const reports = source("app/operador/relatorios/page.tsx");
  const risk = source("app/operador/indicadores/risco/page.tsx");
  const indicators = source("app/operador/indicadores/page.tsx");
  assert.match(reports, /reportUnavailable/);
  assert.match(reports, /AdminAlert tone="danger"/);
  assert.match(risk, /failed \? <AdminAlert tone="danger"/);
  assert.match(risk, /Atualize a página/);
  assert.match(indicators, /hasReadFailure/);
  assert.match(indicators, /Não foi possível carregar os indicadores completos/);
});

test("exportações verificam o papel e percorrem o recorte completo", () => {
  const builder = source("app/operador/relatorios/montar/csv/route.ts");
  const financial = source("app/operador/relatorios/exportar/route.ts");
  const dashboard = source("app/operador/painel/exportar/route.ts");
  assert.match(builder, /operatorCan\(context\.membership\.operator_role, "credit"\)/);
  assert.match(builder, /for \(let start = 0; start < 10_000; start \+= batchSize\)/);
  assert.match(financial, /operatorCan\(context\.membership\.operator_role, "finance"\)/);
  assert.match(dashboard, /operatorCan\(context\.membership\.operator_role, "finance"\)/);
  assert.match(dashboard, /dashboardStores\(data/);
});

test("relatório e exportação compartilham os filtros de loja e segmento", () => {
  const page = source("app/operador/relatorios/page.tsx");
  const exporter = source("app/operador/relatorios/exportar/route.ts");
  assert.match(page, /p_store_id: filters\.valid \? filters\.store : null/);
  assert.match(page, /p_segment: filters\.valid \? filters\.segment : null/);
  assert.match(page, /p_from: previousFrom,[\s\S]*p_store_id: filters\.valid \? filters\.store : null,[\s\S]*p_segment: filters\.valid \? filters\.segment : null/);
  assert.match(page, /loja: filters\.store/);
  assert.match(page, /segmento: filters\.segment/);
  assert.match(exporter, /readPortfolioFilter\(\{ loja: params\.get\("loja"\)(?: \?\? undefined)?, segmento: params\.get\("segmento"\)(?: \?\? undefined)? \}\)/);
  assert.match(exporter, /p_store_id: filters\.store, p_segment: filters\.segment/);
  assert.match(exporter, /operatorCan\(context\.membership\.operator_role, "finance"\)/);
});

test("CPF fica fora do relatório para quem não tem crédito", () => {
  const page = source("app/operador/relatorios/montar/page.tsx");
  const route = source("app/operador/relatorios/montar/csv/route.ts");
  assert.match(page, /canReadCpf/);
  assert.match(page, /key !== "cpf"/);
  assert.match(route, /canReadCpf/);
  assert.match(route, /key !== "cpf"/);
});

test("histórico e auditoria são consultas sem ação de mutação", () => {
  const history = source("app/operador/configuracoes/historico/page.tsx");
  const audit = source("app/operador/auditoria/page.tsx");
  assert.match(history, /change\.event_type === "settings\.changed"/);
  assert.match(history, /change\.differences\.length > 0/);
  assert.match(history, /REVERTIBLE_SETTINGS\.has\(key\)/);
  assert.match(history, /action=\{revertSettingsChange\}/);
  assert.match(history, /<AdminConfirmFormButton confirmation=/);
  assert.match(history, /Desfazer/);
  assert.match(audit, /Nada aqui pode ser editado ou apagado/);
});

test("rotas de gestão, segurança e regras mantêm seus pontos de acesso", () => {
  const reports = [
    "app/operador/painel/page.tsx", "app/operador/tv/page.tsx", "app/operador/indicadores/page.tsx", "app/operador/indicadores/risco/page.tsx",
    "app/operador/safra/page.tsx", "app/operador/relatorios/page.tsx", "app/operador/relatorios/montar/page.tsx", "app/operador/relatorios/atendimentos/page.tsx", "app/operador/relatorios/recebimentos/page.tsx",
  ];
  for (const path of reports) {
    const page = source(path);
    assert.match(page, /requireOperator|requireOperatorPermission|loadDashboardView|operatorCan/);
  }
  for (const path of ["app/operador/equipe/page.tsx", "app/operador/equipe/funcoes/page.tsx", "app/operador/seguranca/page.tsx", "app/operador/lgpd/page.tsx", "app/operador/auditoria/page.tsx"]) {
    assert.match(source(path), /requireOperatorPermission|requireOperator/);
  }
  for (const path of ["app/operador/configuracoes/page.tsx", "app/operador/configuracoes/gestao/page.tsx", "app/operador/configuracoes/historico/page.tsx", "app/operador/configuracoes/documentos/page.tsx", "app/operador/configuracoes/contrato/page.tsx", "app/operador/configuracoes/cobranca/page.tsx", "app/operador/configuracoes/parcelamento/page.tsx", "app/operador/configuracoes/tarifas/page.tsx", "app/operador/configuracoes/consultas/page.tsx", "app/operador/configuracoes/integracoes/page.tsx", "app/operador/configuracoes/funcoes-em-teste/page.tsx", "app/operador/configuracoes/uso-do-produto/page.tsx"]) {
    assert.match(source(path), /requireOperatorPermission|requireOperator/);
  }
  assert.match(source("app/operador/configuracoes/aprovacao-automatica/page.tsx"), /saveAutoApproval|saveCreditSecondReviewThreshold/);
});

test("equipe preserva 2FA e desativação sem apagar dados", () => {
  const page = source("app/operador/equipe/page.tsx");
  assert.match(page, /mfa_enabled/);
  assert.match(page, /resetUserMfa/);
  assert.match(page, /setOperatorAccess/);
  assert.match(page, /ultimo-admin/);
  assert.doesNotMatch(page, /delete.*user|delete.*portfolio/i);
});
