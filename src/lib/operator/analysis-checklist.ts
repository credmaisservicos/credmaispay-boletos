export const CHECKLIST_ITEMS = [
  { key: "identidade", label: "Documento de identidade confere com a ficha" },
  { key: "endereco", label: "Comprovante de endereço recente e em nome do cliente" },
  { key: "extratos", label: "Três extratos conferidos (meses e titular)" },
  { key: "renda", label: "Renda compatível com as parcelas" },
  { key: "telefone", label: "Telefone e e-mail parecem válidos" },
  { key: "historico", label: "Histórico do CPF nas lojas verificado" },
] as const;

export const COMPANY_CHECKLIST_ITEMS = [
  { key: "empresa", label: "Razão social, CNPJ e endereço da compradora conferidos" },
  { key: "identidade_representante", label: "Documento de identidade do representante conferido" },
  { key: "representacao", label: "Documento que autoriza o representante a assinar pela empresa conferido" },
  { key: "extratos_empresa", label: "Extratos em nome da empresa e meses de referência conferidos" },
  { key: "contato_representante", label: "Telefone e e-mail cadastrados para o representante conferidos" },
] as const;
