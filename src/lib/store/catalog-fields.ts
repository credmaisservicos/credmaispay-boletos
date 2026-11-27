export const NICHE_KEYS = [
  "otica", "moveis", "colchoes", "eletro", "celulares", "informatica", "roupas", "calcados", "joias", "cosmeticos",
  "materiais_construcao", "motos_bicicletas", "auto_pecas", "oficina", "pneus", "esportes", "instrumentos", "pet", "saude", "beleza", "educacao", "servicos",
] as const;
export type NicheKey = (typeof NICHE_KEYS)[number];
export const isNicheKey = (value: unknown): value is NicheKey => typeof value === "string" && (NICHE_KEYS as readonly string[]).includes(value);

export const PRODUCT_UNITS = {
  un: "Unidade", par: "Par", kit: "Kit", m: "Metro", m2: "m²", kg: "Quilo (kg)", caixa: "Caixa", saco: "Saco", lata: "Lata",
  litro: "Litro", sessao: "Sessão", hora: "Hora", mes: "Mês",
} as const;
export type ProductUnit = keyof typeof PRODUCT_UNITS;
export const UNIT_KEYS = Object.keys(PRODUCT_UNITS) as ProductUnit[];

/** Catalog photos have public read access. */
export const productPhotoUrl = (path: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""}/storage/v1/object/public/product-photos/${path}`;
