import { createHash } from "node:crypto";

export const STORE_TERMS_VARIABLES = [
  "documento.versao", "documento.vigencia", "documento.hash",
  "empresa.razao_social", "empresa.cnpj", "empresa.endereco", "empresa.email_suporte", "empresa.telefone_suporte",
  "loja.razao_social", "loja.documento", "loja.endereco", "responsavel.nome", "responsavel.cpf_mascarado",
  "unidade.nome", "unidade.matriz", "unidade.credenciamento_versao",
  "anexo1.segmento", "anexo1.adesao", "anexo1.mensalidade", "anexo1.dias_gratis",
  "anexo1.comissao", "anexo1.prazo_antecipacao", "anexo1.pix_tipo", "anexo1.pix_mascarado", "anexo1.pix_titular",
  "anexo1.b2b", "anexo1.horario_analise", "anexo1.validade_aprovacao", "anexo1.prazo_bloqueio_adesao",
  "anexo1.prazo_aviso_mudanca", "anexo1.prazo_contestacao", "anexo1.prazo_troca_pix", "anexo1.prazo_aviso_devolucao",
  "anexo1.prazo_devolucao_antecipacao", "anexo1.prazo_sigilo", "anexo1.prazo_encerramento", "anexo1.prazo_consulta",
  "anexo1.prazo_aviso_incidente", "anexo1.prazo_aviso_api", "anexo1.canal_contestacao",
  "pessoa.nome", "pessoa.funcao", "aceite.data", "aceite.documentos_url", "aceite.painel_url",
  "alteracao.resumo", "alteracao.antes", "alteracao.depois",
  "encerramento.data", "encerramento.solicitante", "encerramento.vendas", "encerramento.antecipacoes", "encerramento.compensacoes",
] as const;

type StoreTermsVariable = (typeof STORE_TERMS_VARIABLES)[number];
const known = new Set<string>(STORE_TERMS_VARIABLES);

/** Render once and use these exact bytes as the source for display, evidence, and PDF. */
export function renderStoreTerms(template: string, variables: Partial<Record<StoreTermsVariable, string>>) {
  const body = template.replace(/\{\{([a-z0-9_]+\.[a-z0-9_]+)\}\}/g, (_, name: StoreTermsVariable) => {
    if (!known.has(name)) throw new Error(`Variável de contrato desconhecida (${name}).`);
    const value = variables[name];
    if (typeof value !== "string" || !value.trim() || value.includes("{{") || value.includes("}}")) {
      throw new Error(`Variável de contrato indisponível (${name}).`);
    }
    return value;
  });
  if (/\{\{|\}\}/.test(body)) throw new Error("Variável de contrato incompleta.");
  return { body, sha256: createHash("sha256").update(body, "utf8").digest("hex") };
}
