import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";
import { operatorHomeHref } from "@/lib/operator/navigation";

export default async function StartPage({ searchParams }: PageProps<"/inicio">) {
  const context = await getAccessContext();
  if (!context) redirect("/entrar");
  if (!context.membership?.active) redirect("/acesso-negado");
  if (context.membership.role === "operator") redirect(operatorHomeHref(context.membership.operator_role, await searchParams));
  if (context.membership.role === "store_admin") redirect(context.unit.needsChoice ? "/inicio/matriz" : "/loja");
  if (context.membership.role === "store_staff") redirect(context.unit.needsChoice ? "/unidades" : "/loja");
  if (context.membership.role === "field_agent") redirect("/rua");
  redirect("/acesso-negado");
}
