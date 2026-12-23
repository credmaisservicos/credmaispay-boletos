import "server-only";
import { table, type PreviewRpcContext, type Row } from "./rpc/shared";
import { fieldData } from "./rpc/field";
import { operatorData } from "./rpc/operator-data";
import { basicsRpc } from "./rpc/basics";
import { networkAndTeamRpc } from "./rpc/network-and-team";
import { storePeopleRpc } from "./rpc/store-people";
import { storeFinanceRpc } from "./rpc/store-finance";
import { billingAndPayoutsRpc } from "./rpc/billing-and-payouts";
import { reportsRpc } from "./rpc/reports";

/**
 * Read-only database functions emulated over the fictitious preview data. `scope` is the store of
 * the preview user (null for the operator), mirroring the access checks of the real functions.
 */
export function previewRpc(
  name: string,
  args: Record<string, unknown>,
  scope: string | null,
  networkAdmin = false,
  actorId?: string,
): { data: unknown } | null {
  const storeFilter = scope ?? (typeof args.p_store_id === "string" ? args.p_store_id : null);
  const inScope = (row: Row) => !storeFilter || row.store_id === storeFilter;
  const mine = (name: string) => table(name).filter((row) => row.store_id === scope);
  const liveSales = () => mine("sales").filter((row) => row.status !== "cancelled");
  const appOf = (sale: Row) => table("applications").find((row) => row.id === sale.application_id);
  const exampleBranch = "00000000-0000-4000-8000-0000000000b2";
  const ctx: PreviewRpcContext = { name, args, scope, networkAdmin, actorId, storeFilter, inScope, mine, liveSales, appOf, exampleBranch };
  for (const group of [basicsRpc, networkAndTeamRpc, storePeopleRpc, storeFinanceRpc, billingAndPayoutsRpc, reportsRpc]) {
    const result = group(ctx);
    if (result !== undefined) return result;
  }

  // Operator-only screens: figures over the same fictitious rows. Never provider (Asaas) results.
  if (scope === null) {
    const data = name.startsWith("field_") ? fieldData(name, args) : operatorData(name, args);
    if (data !== undefined) return { data };
  }
  return null;
}
