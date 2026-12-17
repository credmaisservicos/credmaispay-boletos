export type OperatorApplicationWorkflowInput = {
  status: string;
  hasSale: boolean;
  discarded?: boolean;
  contractStatus: string | null;
  entryCents: number;
  entryStatus: string | null;
  openInstallments: number;
  assignedTo: "me" | "other" | "none";
  canCredit: boolean;
  canDecide: boolean;
};

export type OperatorApplicationWorkflowStep = {
  key: string;
  label: string;
  done: boolean;
  href?: string;
  hint: string;
  owner?: string;
};

export type OperatorApplicationWorkflow = {
  closed: boolean;
  steps: OperatorApplicationWorkflowStep[];
};

const step = (key: string, label: string, done: boolean, href: string | undefined, hint: string, owner?: string): OperatorApplicationWorkflowStep => ({ key, label, done, href, hint, owner });

/**
 * Keeps the operator detail focused on the next real state transition. This is a presentation helper only:
 * permissions and state transitions remain enforced by the server actions and database.
 */
export function operatorApplicationWorkflow(input: OperatorApplicationWorkflowInput): OperatorApplicationWorkflow {
  if (["rejected", "cancelled"].includes(input.status)) return { closed: true, steps: [] };
  if (input.status === "draft") return { closed: false, steps: [input.discarded
    ? step("send", "Rascunho descartado", false, undefined, "Uma pessoa autorizada pode restaurar o rascunho pelo menu Ações.")
    : step("send", "Aguardar o envio da solicitação", false, undefined, "A loja precisa completar o rascunho e enviá-lo para análise.", "Loja"),
  ] };

  const analysisDone = ["approved", "sale_completed"].includes(input.status);
  const steps: OperatorApplicationWorkflowStep[] = [];

  if (input.status === "needs_information") {
    steps.push(step("analysis", "Aguardar informações da loja", false, "?aba=analise#pendencia", "A análise pediu informações. A loja precisa reenviar os itens antes de uma nova decisão.", "Loja"));
  } else if (analysisDone) {
    steps.push(step("analysis", "Decisão registrada", true, "#analise", "A análise de crédito registrou a decisão."));
  } else if (!input.canDecide) {
    const owner = input.assignedTo === "none" ? "Equipe de crédito" : "Analista responsável";
    const hint = input.canCredit && input.assignedTo === "other"
      ? "A solicitação está atribuída. O analista responsável ou um administrador pode registrar a decisão."
      : "Acompanhe a análise de crédito. Analistas e administradores podem registrar a decisão.";
    steps.push(step("analysis", "Acompanhar a análise", false, "#analise", hint, owner));
  } else {
    const owner = input.assignedTo === "me" ? "Você" : input.assignedTo === "other" ? "Analista responsável ou administrador" : "Equipe de crédito";
    const analysisHint = input.assignedTo === "none"
      ? "Assuma a solicitação e confira documentos, capacidade e alertas antes de registrar a decisão."
      : input.assignedTo === "other"
        ? "A solicitação está atribuída. Confirme os documentos e as condições antes de registrar a decisão como administrador."
        : "Confira os documentos e registre a decisão manual da CredCompras.";
    steps.push(step("analysis", "Registrar decisão", false, "#analise", analysisHint, owner));
  }

  if (!input.hasSale) {
    if (input.status === "approved") steps.push(step("sale", "Aguardar a loja concluir a venda", false, "?aba=conversa#conversa", "A aprovação está pronta. A loja precisa concluir a venda com o cliente para criar contrato e parcelas.", "Loja"));
    return { closed: false, steps };
  }

  steps.push(step("sale", "Venda concluída", true, "?aba=venda#venda", "A venda já criou as parcelas da cobrança."));

  const contractDone = input.contractStatus === "accepted";
  steps.push(step("contract", "Aceitar o contrato", contractDone, "?aba=venda#contrato", contractDone
    ? "O contrato foi aceito pelo cliente."
    : "O contrato ainda aguarda o aceite do cliente. Acompanhe a aba Venda e parcelas.", input.contractStatus === "pending" ? "Cliente" : undefined));

  const entryPending = input.entryCents > 0 && input.entryStatus !== "not_required" && input.entryStatus !== "paid";
  if (entryPending) steps.push(step("entry", "Aguardar pagamento da entrada", false, "?aba=venda#entrada", "A entrada ainda não foi confirmada. O pagamento deve ser verificado antes do repasse."));

  if (input.openInstallments > 0) steps.push(step("collection", "Acompanhar cobranças", false, "?aba=cobranca#cobranca", "Há parcelas em aberto. Use o histórico de cobrança para acompanhar contatos e promessas.", "Financeiro da CredCompras"));
  return { closed: false, steps };
}
