/**
 * ERP button colors by intent (docs/design/erp/padrao-botoes.md). The intent comes from the
 * button's own words, so every screen follows the same standard without per-page classes.
 */
export type ButtonIntent = "approve" | "danger" | "pending" | "contact" | "assign" | "file" | "navigate";

const RULES: [ButtonIntent, RegExp][] = [
  ["danger", /^(recusar|excluir|cancelar|desfazer|remover|bloquear|suspender|estornar|descartar|revogar|desativar|desconectar|apagar|negar|arquivar|baixar como perda|tirar)/],
  ["approve", /^(aprovar|concluir|confirmar|registrar pagamento|dar baixa|marcar como pago|liberar|ativar|aceitar|finalizar|pagar|quitar|conferir)/],
  ["pending", /^(pend[eê]ncia|pedir|solicitar|adiar|lembrar|pausar|retomar|reagendar|prometeu|promessa|registrar promessa|ver pend[eê]ncia|\+\s?\d+\s?dias?|segunda|amanh[aã]|pr[oó]xima semana)/],
  ["contact", /^(cobrar|enviar|reenviar|whatsapp|ligar|abrir conversa|conversa|mensagem|lembrete|responder|notificar|e-?mail|registrar contato|negociar|enviar link)/],
  ["assign", /^(assumir|atribuir|pegar para mim|distribuir|transferir)/],
  ["file", /^(exportar|imprimir|baixar(?! como)|extrato|relat[oó]rio|planilha|csv|pdf|2[ªa] via|emitir|carn[eê])/],
  ["navigate", /^(abrir|ver|visualizar|pr[eé]via|voltar|mais|filtros|detalhes|ficha|todas|todos|colunas|vis[oõ]es|hist[oó]rico|eventos|financeiro|concilia[cç][aã]o|auditoria|tesouraria|calend[aá]rio|painel|[←→‹›]|m[eê]s anterior|pr[oó]ximo m[eê]s|em aberto|avisos|sa[uú]de|cobran[cç]a de hoje|entregas|comiss[oõ]es)/],
];

/** Intent of a button by its label (accents and case ignored at the start of the text). */
export function buttonIntent(label: string): ButtonIntent | null {
  const text = label.replace(/\s+/g, " ").trim().toLowerCase();
  if (!text) return null;
  return RULES.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}
