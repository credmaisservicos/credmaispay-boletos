import { redirect } from "next/navigation";
import { selectUnitForNavigation } from "@/app/actions/units";
import type { NetworkUnit } from "@/app/unidades/network-overview";
import { getAccessContext } from "@/lib/auth/access";
import { requestUnitSelection } from "@/lib/store/active-unit.ts";

/** Start a network administrator in the operating panel of their head office. */
export async function GET() {
  const context = await getAccessContext();
  if (!context) redirect("/entrar");
  if (!context.membership?.active) redirect("/acesso-negado");
  if (context.membership.role === "operator" || context.membership.role === "field_agent") redirect("/inicio");
  if (!context.unit.needsChoice) redirect("/inicio");
  if (context.membership.role !== "store_admin" || (await requestUnitSelection()).explicit) redirect("/unidades");

  const { data, error } = await context.client.rpc("my_store_network");
  const matrix = !error && Array.isArray(data) ? (data as NetworkUnit[]).find((unit) => unit.is_head_office && unit.active) : undefined;
  if (!matrix) redirect("/unidades");

  const selection = new FormData();
  selection.set("unit_id", matrix.store_id);
  const selected = await selectUnitForNavigation(selection);
  redirect(selected.unitId ? "/inicio?matriz=1" : selected.href);
}
