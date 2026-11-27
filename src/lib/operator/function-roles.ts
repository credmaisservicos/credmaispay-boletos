export const OPERATOR_FUNCTION_LABELS = { collection: "Cobrança", support: "Atendimento", auditor: "Auditoria" } as const;
export type OperatorFunction = keyof typeof OPERATOR_FUNCTION_LABELS;
export const OPERATOR_FUNCTION_HOME = "/operador/funcoes";

export function operatorFunction(value: unknown): OperatorFunction | null {
  return value === "collection" || value === "support" || value === "auditor" ? value : null;
}
