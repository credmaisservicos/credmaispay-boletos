import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { buttonIntent } = loadTs("src/components/erp/button-intents.ts");

test("button colors follow the action intent written on the button", () => {
  const cases = {
    "Aprovar": "approve", "Concluir venda": "approve", "Confirmar baixa": "approve",
    "Recusar": "danger", "Excluir loja": "danger", "Desfazer baixa manual": "danger", "Baixar como perda": "danger",
    "Pendência": "pending", "Pedir documentos": "pending", "+1 dia": "pending", "Segunda": "pending", "Adiar": "pending", "Lembrar depois": "pending",
    "Cobrar": "contact", "Abrir conversa": "contact", "Enviar link de aceite": "contact", "Ligar": "contact",
    "Assumir": "assign", "Atribuir": "assign", "Pegar para mim": "assign",
    "Exportar CSV": "file", "Imprimir": "file", "2ª via": "file", "Baixar planilha": "file",
    "Abrir ficha": "navigate", "Prévia": "navigate", "Voltar": "navigate", "Mais": "navigate",
    "Histórico": "navigate", "Financeiro": "navigate", "Eventos": "navigate",
    "← Mês anterior": "navigate", "Próximo mês →": "navigate", "← novembro": "navigate", "Saúde do sistema": "navigate",
    "Avisos do Asaas": "navigate", "Cobrança de hoje": "navigate", "Em aberto": "navigate", "Comissões": "navigate",
  };
  for (const [label, intent] of Object.entries(cases)) assert.equal(buttonIntent(label), intent, label);
  for (const label of ["Analisar", "Pegar próxima", "Salvar", "", "   "]) assert.equal(buttonIntent(label), null, label);
});
