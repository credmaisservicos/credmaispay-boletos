export const APPLICATION_GROUPS: { key: string; label: string; statuses: string[] | null }[] = [
  { key: "todas", label: "Todas", statuses: null },
  { key: "abertas", label: "Abertas", statuses: ["submitted", "in_review", "needs_information"] },
  { key: "aprovadas", label: "Aprovadas", statuses: ["approved"] },
  { key: "expiradas", label: "Expiradas", statuses: ["expired"] },
  { key: "vendidas", label: "Vendas concluídas", statuses: ["sale_completed"] },
  { key: "recusadas", label: "Recusadas", statuses: ["rejected", "cancelled"] },
  { key: "rascunhos", label: "Rascunhos", statuses: ["draft"] },
];


export function operatorApplicationGroup(key: string | undefined) {
  return APPLICATION_GROUPS.find(item => item.key === key) ?? APPLICATION_GROUPS[0];
}
