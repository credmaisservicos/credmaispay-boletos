const messages: Record<string, string> = {
  unsupported_fields: "Há campos que este importador ainda não aceita.",
  invalid_fields: "Há um campo com tipo, formato ou valor inválido.",
  missing_identity: "Informe SKU, código de barras ou nome.",
  missing_new_product_fields: "Para cadastrar um produto, informe nome e preço em centavos.",
  ambiguous_identity: "Os identificadores apontam para mais de um produto.",
  inactive_or_service: "O identificador pertence a um item arquivado.",
  kind_mismatch: "O item já existe com outro tipo (produto ou serviço).",
  network_price_locked: "A Matriz controla o preço deste produto.",
  price_below_entry: "O preço tem de ser maior que a entrada cadastrada.",
  duplicate_in_batch: "Outra linha deste lote aponta para o mesmo produto.",
  pf_only: "Cadastro de pessoa jurídica exige outro fluxo.",
  invalid_cpf: "Confira o CPF.",
  invalid_birth_date: "Confira a data de nascimento.",
  missing_new_customer_fields: "Informe nome e telefone com DDD para cadastrar.",
  contact_verification_required: "O destino de contato exige verificação.",
  record_unavailable: "Cadastro arquivado ou fora do seu acesso.",
  duplicate_cpf: "CPF repetido no arquivo.",
  invalid_observation: "A observação tem de ser texto com até 1.000 caracteres.",
  observation_access_required: "Seu perfil precisa de permissão para ler e editar clientes para registrar a observação.",
  invalid_nfe_item: "Confira o nome, GTIN, NCM, quantidade, custo e referência do item na NF-e.",
  nfe_unsupported_unit: "A unidade de comercialização do XML ainda não corresponde a uma unidade do catálogo.",
  nfe_stock_quantity: "O estoque aceita quantidades inteiras de até 100.000 por entrada. Você pode refazer a prévia sem movimentar o estoque.",
  nfe_price_unavailable: "O custo e a margem não produzem um preço permitido.",
  nfe_receipt_product_changed: "O item da nota já foi associado a outro registro do catálogo.",
  nfe_catalog_unit_mismatch: "A unidade da NF-e difere da unidade atual do produto.",
  nfe_catalog_ncm_mismatch: "O NCM da NF-e difere do NCM atual do produto.",
  nfe_stock_unavailable: "O estoque deste produto exige uma variação, está desativado ou atingiu o limite.",
  nfe_duplicate_item: "O mesmo item da mesma NF-e aparece mais de uma vez no lote.",
};

export function describeImportError(code: string) {
  return Object.hasOwn(messages, code) ? messages[code] : "Confira os dados da linha.";
}

export function importErrorsHref(jobId: string, storeId: string) {
  return `/loja/importacoes/${jobId}/erros?unidade=${encodeURIComponent(storeId)}`;
}
