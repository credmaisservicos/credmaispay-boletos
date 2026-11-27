const messages: Record<string, string> = {
  unsupported_fields: "Há campos que este importador ainda não aceita.",
  invalid_fields: "Há um campo com tipo, formato ou valor inválido.",
  missing_identity: "Informe SKU, código de barras ou nome.",
  missing_new_product_fields: "Para cadastrar um produto, informe nome e preço em centavos.",
  ambiguous_identity: "Os identificadores apontam para mais de um produto.",
  inactive_or_service: "O identificador pertence a um item arquivado ou a um serviço.",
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
};

export function describeImportError(code: string) {
  return Object.hasOwn(messages, code) ? messages[code] : "Confira os dados da linha.";
}

export function importErrorsHref(jobId: string) {
  return `/loja/importacoes/${jobId}/erros`;
}
