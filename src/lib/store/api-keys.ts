export const STORE_INTEGRATIONS_PATH = "/loja/integracoes";

export const API_KEY_SCOPES = {
  "clientes:ler": "Consultar clientes",
  "clientes:gravar": "Importar clientes",
  "produtos:ler": "Consultar produtos",
  "produtos:gravar": "Importar produtos",
  "solicitacoes:ler": "Consultar situação de solicitações",
  "vendas:ler": "Consultar resumo das vendas",
  "antecipacoes:ler": "Consultar antecipações",
  "parcelas:ler": "Consultar parcelas, boletos e atrasos",
} as const;

export type ApiKeyScope = keyof typeof API_KEY_SCOPES;
export const API_KEY_SCOPE_IDS = Object.keys(API_KEY_SCOPES) as ApiKeyScope[];

export type ApiKeyIssueState = {
  error?: string;
  credential?: string;
};
