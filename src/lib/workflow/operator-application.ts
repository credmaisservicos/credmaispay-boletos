export type OperatorApplicationWorkflowInput = {
  status: string;
  hasSale: boolean;
  contractStatus: string | null;
  entryCents: number;
  entryStatus: string | null;
  openInstallments: number;
  assignedTo: "me" | "other" | "none";
  canCredit: boolean;
};

export type OperatorApplicationWorkflowStep = {
  key: string;
  label: string;
  done: boolean;
  href: string;
  hint: string;
};

export type OperatorApplicationWorkflow = {
  closed: boolean;
  steps: OperatorApplicationWorkflowStep[];
};

const step = (key: string, label: string, done: boolean, href: string, hint: string): OperatorApplicationWorkflowStep => ({ key, label, done, href, hint });

/**
 * Keeps the operator detail focused on the next real state transition. This is a presentation helper only:
 * permissions and state transitions remain enforced by the server actions and database.
 */
export function operatorApplicationWorkflow(input: OperatorApplicationWorkflowInput): OperatorApplicationWorkflow {
  if (["rejected", "cancelled"].includes(input.status)) return { closed: true, steps: [] };

  const analysisDone = ["approved", "sale_completed"].includes(input.status);
  const steps: OperatorApplicationWorkflowStep[] = [];

  if (input.status === "needs_information") {
    steps.push(step("analysis", "Aguardar documentos da loja", false, "?aba=conversa#conversa", "A análise pediu informações. A loja precisa reenviar os itens antes de uma nova decisão."));
  } else {
    const analysisHint = input.assignedTo === "other"
      ? "Esta solicitação está com outro analista. Aguarde a decisão ou acompanhe a conversa."
      : input.assignedTo === "none" && input.canCredit
        ? "Assuma a solicitação e confira documentos, capacidade e alertas antes de registrar a decisão."
        : "Confira os documentos e registre a decisão manual da CredMaisPay.";
    steps.push(step("analysis", "Registrar decisão", analysisDone, "#analise", analysisHint));
  }

  if (!input.hasSale) {
    if (input.status === "approved") steps.push(step("sale", "Aguardar a loja concluir a venda", false, "?aba=conversa#conversa", "A aprovação está pronta. A loja precisa concluir a venda com o cliente para criar contrato e parcelas."));
    return { closed: false, steps };
  }

  steps.push(step("sale", "Venda concluída", true, "?aba=venda#venda", "A venda já criou as parcelas da cobrança."));

  const contractDone = input.contractStatus === "accepted";
  steps.push(step("contract", "Aceitar o contrato", contractDone, "?aba=venda#contrato", contractDone
    ? "O contrato foi aceito pelo cliente."
    : "O contrato ainda aguarda o aceite do cliente; acompanhe a aba Venda e parcelas."));

  const entryPending = input.entryCents > 0 && input.entryStatus !== "not_required" && input.entryStatus !== "paid";
  if (entryPending) steps.push(step("entry", "Aguardar pagamento da entrada", false, "?aba=venda#entrada", "A entrada ainda não foi confirmada. O pagamento deve ser verificado antes do repasse."));

  if (input.openInstallments > 0) steps.push(step("collection", "Acompanhar cobranças", false, "?aba=cobranca#cobranca", "Há parcelas em aberto. Use o histórico de cobrança para registrar contato e promessas."));
  return { closed: false, steps };
}

