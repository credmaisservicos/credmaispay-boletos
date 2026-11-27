export const SIMILARITY_LABELS = {
  telefone: "Mesmo telefone",
  email: "Mesmo e-mail",
  endereco: "Mesmo CEP e número",
  nome: "Mesmo nome e nascimento",
} as const;

export type SimilarityReason = keyof typeof SIMILARITY_LABELS;

export function customerComparisonHref(groupId: string, applicationId?: string, page?: number) {
  const params = new URLSearchParams({ grupo: groupId });
  if (applicationId) params.set("solicitacao", applicationId);
  if (page && page > 1) params.set("pagina", String(page));
  return `/operador/cadastros-parecidos?${params}`;
}
