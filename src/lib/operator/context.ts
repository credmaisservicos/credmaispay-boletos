import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/access";
import { operatorCan, type OperatorPermission } from "@/lib/operator/permissions";

/**
 * Operator access context, deduplicated per request between the layout and the page.
 * Every operator page still calls it so each route validates the role on its own.
 */
export const requireOperator = cache(() => requireRole(["operator"]));

/** Operator page restricted to a permission (the database enforces the same rule on every action). */
export async function requireOperatorPermission(permission: OperatorPermission) {
  const context = await requireOperator();
  if (!operatorCan(context.membership.operator_role ?? "admin", permission)) redirect("/operador/fila?sem-permissao=1");
  return context;
}
