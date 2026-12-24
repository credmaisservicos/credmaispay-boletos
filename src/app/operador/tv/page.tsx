import { redirect } from "next/navigation";
import { requireOperator } from "@/lib/operator/context";
import { operatorHomeHref, operatorNavigation } from "@/lib/operator/navigation";

export default async function OperatorTvPage() {
  const { membership } = await requireOperator();
  const canSeePanel = operatorNavigation(membership.operator_role).some((group) =>
    group.items.some((item) => item.tabs.some((tab) => tab.href === "/operador/painel")),
  );
  redirect(canSeePanel ? "/operador/painel" : operatorHomeHref(membership.operator_role));
}
