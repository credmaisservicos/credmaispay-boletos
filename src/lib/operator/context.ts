import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getAccessContext, requireRole } from "@/lib/auth/access";
import { operatorCan, type OperatorPermission } from "@/lib/operator/permissions";
import { OPERATOR_FUNCTION_HOME, type OperatorFunction } from "@/lib/operator/function-roles";

/**
 * Operator access context, deduplicated per request between the layout and the page.
 * Every operator page still calls it so each route validates the role on its own.
 */
export const loadOperatorAccess = cache(() => getAccessContext(["operator"]));
export const requireOperator = cache(async () => requireRole(["operator"], await loadOperatorAccess()));

export async function requireOperatorFunction(expected?: OperatorFunction) {
  const access = await loadOperatorAccess();
  if (!access) redirect("/entrar");
  if (!access.operatorFunction) redirect("/acesso-negado");
  if (expected && access.operatorFunction !== expected) redirect(OPERATOR_FUNCTION_HOME);
  return { ...access, operatorFunction: access.operatorFunction };
}

/** Operator page restricted to a permission (the database enforces the same rule on every action). */
export async function requireOperatorPermission(permission: OperatorPermission) {
  const context = await requireOperator();
  if (!operatorCan(context.membership.operator_role, permission)) redirect("/operador/fila?sem-permissao=1");
  return context;
}
