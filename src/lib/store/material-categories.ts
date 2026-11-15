/**
 * Categories of the marketing materials. The category is the part of the title before " · "
 * (e.g. "Calçados · Seu próximo passo começa aqui"); each one belongs to a group shown as a filter, and to the
 * store segments it suits, so the store sees the materials of its own line of business first.
 */
export const MATERIAL_GROUPS: Record<string, string> = {
  geral: "Para todas as lojas",
  moda: "Moda e calçados",
  casa: "Casa e móveis",
  tecnologia: "Eletro e tecnologia",
  construcao: "Construção e ferramentas",
  veiculos: "Veículos",
  oticas: "Óticas",
  beleza: "Beleza e acessórios",
  lazer: "Esporte, lazer e música",
  outros: "Outros ramos",
};

const CATEGORIES: Record<string, { group: keyof typeof MATERIAL_GROUPS; segments: string[] }> = {
  "Loja parceira": { group: "geral", segments: [] },
  "Moda feminina": { group: "moda", segments: ["roupas"] },
  "Moda masculina": { group: "moda", segments: ["roupas"] },
  "Moda infantil": { group: "moda", segments: ["roupas"] },
  "Calçados": { group: "moda", segments: ["calcados"] },
  "Móveis": { group: "casa", segments: ["moveis"] },
  "Móveis de cozinha": { group: "casa", segments: ["moveis"] },
  "Móveis de escritório": { group: "casa", segments: ["moveis"] },
  "Colchões": { group: "casa", segments: ["colchoes", "moveis"] },
  "Utilidades domésticas": { group: "casa", segments: ["moveis", "eletro"] },
  "Eletrodomésticos": { group: "tecnologia", segments: ["eletro"] },
  "Celulares": { group: "tecnologia", segments: ["celulares"] },
  "Informática": { group: "tecnologia", segments: ["informatica"] },
  "Materiais de construção": { group: "construcao", segments: ["materiais_construcao"] },
  "Ferramentas": { group: "construcao", segments: ["materiais_construcao"] },
  "Autopeças": { group: "veiculos", segments: ["auto_pecas"] },
  "Motos": { group: "veiculos", segments: ["motos_bicicletas"] },
  "Bicicletas": { group: "veiculos", segments: ["motos_bicicletas", "esportes"] },
  "Perfumaria e beleza": { group: "beleza", segments: ["cosmeticos", "beleza"] },
  "Salão e barbearia": { group: "beleza", segments: ["beleza"] },
  "Relógios e joias": { group: "beleza", segments: ["joias"] },
  "Esportes": { group: "lazer", segments: ["esportes", "calcados"] },
  "Instrumentos musicais": { group: "lazer", segments: ["instrumentos"] },
  "Brinquedos": { group: "lazer", segments: [] },
  "Pet shop": { group: "lazer", segments: ["pet"] },
  "Ótica": { group: "oticas", segments: ["otica"] },
  "Malas": { group: "lazer", segments: [] },
  "Papelaria": { group: "outros", segments: ["educacao"] },
  "Mercado": { group: "outros", segments: [] },
  "Agropecuária": { group: "outros", segments: [] },
};

export function materialCategory(title: string) {
  const name = title.includes(" · ") ? title.split(" · ")[0].trim() : "";
  const known = CATEGORIES[name];
  return { name: name || "Outros", group: known?.group ?? (name ? "outros" : "geral"), segments: known?.segments ?? [] };
}
