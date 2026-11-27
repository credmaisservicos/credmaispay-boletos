import { redirect } from "next/navigation";
import { loadOperatorAccess, requireOperator } from "@/lib/operator/context";
import { OPERATOR_FUNCTION_HOME } from "@/lib/operator/function-roles";
import { operatorHomeHref } from "@/lib/operator/navigation";

export default async function OperatorHome({ searchParams }: PageProps<"/operador">) {
  if ((await loadOperatorAccess())?.operatorFunction) redirect(OPERATOR_FUNCTION_HOME);
  const { membership } = await requireOperator();
  redirect(operatorHomeHref(membership.operator_role, await searchParams));
}
