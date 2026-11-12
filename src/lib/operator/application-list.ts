import type { ApplicationListRow } from "@/lib/queries/applications";

export const APPLICATION_GROUPS: { key: string; label: string; statuses: string[] | null }[] = [
  { key: "todas", label: "Todas", statuses: null },
  { key: "abertas", label: "Abertas", statuses: ["submitted", "in_review", "needs_information"] },
  { key: "aprovadas", label: "Aprovadas", statuses: ["approved"] },
  { key: "vendidas", label: "Vendas concluídas", statuses: ["sale_completed"] },
  { key: "recusadas", label: "Recusadas", statuses: ["rejected", "cancelled"] },
  { key: "rascunhos", label: "Rascunhos", statuses: ["draft"] },
];

type Loaded = { rows: ApplicationListRow[]; customers: Map<string, string>; customerCpfs: Map<string, string>; stores: Map<string, string> };

/** Same search and status group for the page and for the CSV export, so both show the same list. */
export function filterApplications(result: Loaded, rawQuery: string, groupKey: string | undefined) {
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const digits = q.replace(/\D/g, "");
  const group = APPLICATION_GROUPS.find((item) => item.key === groupKey) ?? APPLICATION_GROUPS[0];
  const matches = result.rows.filter((row) => !q
    || [result.customers.get(row.customer_id), row.protocol, result.stores.get(row.store_id)].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q))
    || (digits.length >= 3 && result.customerCpfs.get(row.customer_id)?.includes(digits)));
  return { group, matches, filtered: group.statuses ? matches.filter((row) => group.statuses!.includes(row.status)) : matches };
}
