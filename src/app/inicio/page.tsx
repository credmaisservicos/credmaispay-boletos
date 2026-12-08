import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";
import { payoutNoticeHref, payoutNoticeLoginHref, payoutNoticeUnit } from "@/lib/auth/payout-notice-target";
import { operatorHomeHref } from "@/lib/operator/navigation";
import { OPERATOR_FUNCTION_HOME } from "@/lib/operator/function-roles";

export default async function StartPage({ searchParams }: PageProps<"/inicio">) {
  const [{ unidade_aviso, matriz, ...operatorParams }, context] = await Promise.all([searchParams, getAccessContext()]);
  if (!context) redirect(payoutNoticeLoginHref(unidade_aviso));
  if (context.operatorFunction) redirect(OPERATOR_FUNCTION_HOME);
  if (!context.membership?.active) redirect("/acesso-negado");
  if (context.membership.role === "operator") redirect(operatorHomeHref(context.membership.operator_role, operatorParams));
  if (context.membership.role === "store_admin" || context.membership.role === "store_staff") {
    const unitNoticeId = payoutNoticeUnit(unidade_aviso);
    if (unitNoticeId) redirect(payoutNoticeHref(unitNoticeId));
  }
  if (context.membership.role === "store_admin") {
    if (context.unit.needsChoice) redirect(matriz === "1" ? "/unidades" : "/inicio/matriz");
    const terms = await context.client.rpc("store_terms_required");
    if (!terms.error && terms.data === true) {
      const { data: offer, error } = await context.client.rpc("store_terms_signing_context");
      if (!error && offer && typeof offer === "object" && !Array.isArray(offer)
        && typeof offer.id === "string" && offer.accepted === false) redirect("/loja/contratos");
    }
    // The administrator of a network starts in the administration of the stores, not at the counter of one of them.
    if (context.unit.multi) {
      const { data: network } = await context.client.rpc("my_store_network");
      if (Array.isArray(network) && (network as { is_head_office: boolean }[]).some((unit) => unit.is_head_office)) redirect("/unidades/equipe");
    }
    redirect("/loja");
  }
  if (context.membership.role === "store_staff") redirect(context.unit.needsChoice ? "/unidades" : "/loja");
  if (context.membership.role === "field_agent") redirect("/rua");
  redirect("/acesso-negado");
}
