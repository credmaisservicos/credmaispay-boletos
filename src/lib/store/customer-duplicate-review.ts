export const DUPLICATE_REVIEW_SUBJECT = "Revisão de cadastros duplicados";
export const DUPLICATE_REVIEW_REASONS = {
  nome: "Nome ou dados de identificação semelhantes",
  contato: "Telefone ou e-mail em comum",
  cadastro: "Dois cadastros informados pelo cliente",
} as const;
export const DUPLICATE_REVIEW_CAPABILITIES = ["clientes_ler", "clientes_editar", "suporte_ler", "suporte_editar"] as const;
