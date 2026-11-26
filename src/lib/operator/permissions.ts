/**
 * Operator roles (same rule as private.operator_can in the database, which is what enforces it):
 * admin does everything; analyst decides credit; finance handles payments, boletos, agreements,
 * cancellations, payouts and store fees. Every operator can read.
 */
export type OperatorRole = "admin" | "analyst" | "finance";
export type OperatorPermission = "admin" | "credit" | "finance";

export const OPERATOR_ROLE_LABELS: Record<OperatorRole, string> = {
  admin: "Administrador",
  analyst: "Analista de crédito",
  finance: "Financeiro",
};

export function operatorRoleOf(membership: { operator_role?: string | null } | null | undefined): OperatorRole | null {
  const role = membership?.operator_role;
  return role === "admin" || role === "analyst" || role === "finance" ? role : null;
}

export function operatorCan(role: string | null | undefined, permission: OperatorPermission) {
  if (role === "admin") return true;
  if (permission === "credit") return role === "analyst";
  if (permission === "finance") return role === "finance";
  return false;
}
