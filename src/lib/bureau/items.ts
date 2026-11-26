/** Catalog row as cached in bureau_items (provider price in cents). */
export type BureauItem = { code: string; name: string; price_cents: number; documents: string[]; requires_cep: boolean; updated_at: string };

export const MAX_BUREAU_REUSE_DAYS = 90;

export const BUREAU_GROUPS = ["Cadastro e Receita", "Score", "Restrições SPC/Serasa/Boa Vista", "Protestos e outros", "Pacotes completos"] as const;
const GROUP_OF: Record<string, (typeof BUREAU_GROUPS)[number]> = {
  cpf_receita: "Cadastro e Receita", renda_presumida: "Cadastro e Receita",
  credcadastral: "Score", ic_bacen: "Score", quod: "Score", risco_cnpj: "Score",
  serasa_premium: "Restrições SPC/Serasa/Boa Vista", boavista: "Restrições SPC/Serasa/Boa Vista",
  cenprot: "Protestos e outros", cadin: "Protestos e outros", ccf: "Protestos e outros", processos: "Protestos e outros",
  analise_credito_completa: "Pacotes completos", analise_credito_empresa: "Pacotes completos",
};
/** Items unknown to this list (new in the provider catalog) go to "Protestos e outros", or bundles by name. */
export const bureauGroup = (code: string) => GROUP_OF[code] ?? (code.startsWith("analise_") ? "Pacotes completos" : "Protestos e outros");

export const BUREAU_DESCRIPTIONS: Record<string, string> = {
  cpf_receita: "Situação cadastral do CPF na Receita Federal, nome e nascimento.",
  cenprot: "Protestos em cartório no Brasil (CENPROT).",
  credcadastral: "Score SCPC básico e pendências financeiras.",
  serasa_premium: "Score e restrições Serasa, SPC e SCPC.",
  ic_bacen: "Score com base no SCR do Banco Central.",
  boavista: "Score e débitos na Boa Vista.",
  quod: "Score e informações do birô Quod.",
  risco_cnpj: "Score e restrições da empresa.",
  cadin: "Pendências com órgãos federais (CADIN).",
  ccf: "Cheques sem fundo (CCF).",
  processos: "Processos judiciais em nome do documento.",
  renda_presumida: "Estimativa de renda (precisa do CEP).",
  analise_credito_completa: "Pacote completo de crédito para CPF.",
  analise_credito_empresa: "Pacote completo de crédito para CNPJ.",
};

/** Store price = provider price + markup, rounded half up (same as private.bureau_store_price). */
export const bureauStorePrice = (priceCents: number, markupBps: number) => Math.floor((priceCents * (10000 + markupBps) + 5000) / 10000);

export const documentLabel = (documents: string[]) => documents.map((doc) => doc.toUpperCase()).join(" e ");

/** Document for lists: only the last digits. */
export const maskDocument = (doc: string) => `${"*".repeat(Math.max(0, doc.length - 4))}${doc.slice(-4)}`.replace(/^\*+/, (stars) => stars.length > 3 ? "***" : stars);

export const BUREAU_STATUS: Record<string, [string, string]> = {
  processando: ["Processando", "status-pending"],
  concluido: ["Concluída", "status-approved"],
  erro: ["Falhou", "status-declined"],
};

// Self-check (dev): markup rounding.
if (process.env.NODE_ENV !== "production" && (bureauStorePrice(30, 5000) !== 45 || bureauStorePrice(70, 5000) !== 105 || bureauStorePrice(1, 5000) !== 2 || bureauStorePrice(650, 0) !== 650)) {
  throw new Error("bureauStorePrice self-check failed");
}
