export const REQUEST_ERRORS: Record<string, string> = {
  invalid: "Escreva a sua mensagem (mínimo 3 letras).", too_many: "Muitos pedidos hoje. Aguarde a resposta.", invalid_session: "Sua sessão terminou. Entre novamente.",
  too_large: "O arquivo ultrapassa o limite de 10 MB. Reduza o tamanho e tente novamente.",
  payment_busy: "Uma cobrança está sendo atualizada. Aguarde alguns minutos e tente enviar o comprovante novamente.",
  unsupported_charge: "Não foi possível cancelar todas as cobranças com segurança. Fale com a CredCompras antes de enviar o comprovante.",
};
export const MAX_REQUEST_FILE_BYTES = 10 * 1024 * 1024;
