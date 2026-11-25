import { redirect } from "next/navigation";
import { requireOperator } from "@/lib/operator/context";
import { operatorHomeHref } from "@/lib/operator/navigation";

export default async function OperatorHome({ searchParams }: PageProps<"/operador">) {
  const { membership } = await requireOperator();
  redirect(operatorHomeHref(membership.operator_role, await searchParams));
}
