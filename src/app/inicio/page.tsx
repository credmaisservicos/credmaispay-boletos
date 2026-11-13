import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";

export default async function StartPage() {
  const context = await getAccessContext();
  if (!context) redirect("/entrar");
  if (!context.membership?.active) redirect("/acesso-negado");
  if (context.membership.role === "operator") redirect("/operador/fila");
  if (context.membership.role === "store_admin" || context.membership.role === "store_staff") redirect(context.unit.needsChoice ? "/unidades" : "/loja");
  if (context.membership.role === "field_agent") redirect("/rua");
  redirect("/acesso-negado");
}
