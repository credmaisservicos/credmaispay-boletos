/**
 * Customer reminder templates (e-mail and WhatsApp), editable by admins in Mensagens ao cliente.
 * The defaults below are used while no custom text is saved. Placeholders are replaced with plain
 * text; the e-mail is escaped and turned into paragraphs by the worker.
 */
export type MessageKey = "email_reminder" | "email_overdue" | "whatsapp_reminder" | "whatsapp_overdue";
export type MessageTemplate = { subject: string | null; body: string };

export const MESSAGE_KEYS: { key: MessageKey; channel: "email" | "whatsapp"; label: string; hint: string }[] = [
  { key: "email_reminder", channel: "email", label: "E-mail: lembrete de vencimento", hint: "Enviado dias antes e no dia do vencimento." },
  { key: "email_overdue", channel: "email", label: "E-mail: parcela em atraso", hint: "Enviado nos dias de atraso da régua de cobrança." },
  { key: "whatsapp_reminder", channel: "whatsapp", label: "WhatsApp: lembrete de vencimento", hint: "Enviado dias antes e no dia do vencimento." },
  { key: "whatsapp_overdue", channel: "whatsapp", label: "WhatsApp: parcela em atraso", hint: "Enviado nos dias de atraso da régua de cobrança." },
];

export const MESSAGE_PLACEHOLDERS = [
  { key: "{{nome}}", label: "primeiro nome do cliente" },
  { key: "{{valor}}", label: "valor da parcela" },
  { key: "{{vencimento}}", label: "data de vencimento" },
  { key: "{{valor_atualizado}}", label: "valor com multa e juros até hoje" },
  { key: "{{encargos}}", label: "frase sobre multa e juros (vazia antes do vencimento)" },
  { key: "{{link}}", label: "link do boleto" },
  { key: "{{linha_digitavel}}", label: "linha digitável (vazia se não houver)" },
  { key: "{{protocolo}}", label: "protocolo da compra" },
] as const;

export const DEFAULT_MESSAGES: Record<MessageKey, MessageTemplate> = {
  email_reminder: {
    subject: "Lembrete: seu boleto vence em {{vencimento}}",
    body: "Olá, {{nome}}.\n\nA parcela da sua compra vence em {{vencimento}}.\n\nValor: {{valor}}\n\nLinha digitável: {{linha_digitavel}}\n\nProtocolo: {{protocolo}}\n\nSe você já pagou, desconsidere este lembrete.",
  },
  email_overdue: {
    subject: "Boleto em atraso: venceu em {{vencimento}}",
    body: "Olá, {{nome}}.\n\nA parcela da sua compra venceu em {{vencimento}} e ainda consta em aberto.\n\nValor: {{valor}}\n\n{{encargos}}\n\nLinha digitável: {{linha_digitavel}}\n\nProtocolo: {{protocolo}}\n\nSe você já pagou, desconsidere este lembrete.",
  },
  whatsapp_reminder: {
    subject: null,
    body: "Olá, {{nome}}!\n\nLembrete CredMaisPay: seu boleto de {{valor}} vence em {{vencimento}}.\n\nAcesse: {{link}}\n\nLinha digitável: {{linha_digitavel}}\n\nProtocolo: {{protocolo}}\n\nSe você já pagou, desconsidere este lembrete.",
  },
  whatsapp_overdue: {
    subject: null,
    body: "Olá, {{nome}}!\n\nLembrete CredMaisPay: seu boleto de {{valor}} venceu em {{vencimento}} e ainda consta em aberto.\n\n{{encargos}}\n\nAcesse: {{link}}\n\nLinha digitável: {{linha_digitavel}}\n\nProtocolo: {{protocolo}}\n\nSe você já pagou, desconsidere este lembrete.",
  },
};

export type MessageValues = {
  nome: string; valor: string; vencimento: string; valor_atualizado: string; encargos: string;
  link: string; linha_digitavel: string; protocolo: string;
};

/**
 * Replaces the placeholders. Lines whose only content was an empty placeholder (e.g. no digitable
 * line) are dropped, and runs of blank lines collapse, so optional data never leaves "Linha: ".
 */
export function renderMessage(text: string, values: MessageValues) {
  const lines = text.replace(/\r\n/g, "\n").split("\n").flatMap((line) => {
    const used = [...line.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1] as keyof MessageValues);
    const filled = line.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => name in values ? values[name as keyof MessageValues] : whole);
    if (used.length && used.every((name) => name in values && !values[name])) return [];
    return [filled];
  });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function sampleValues(): MessageValues {
  return {
    nome: "Maria", valor: "R$ 150,00", vencimento: "10 de dezembro de 2026", valor_atualizado: "R$ 153,15",
    encargos: "Após o vencimento incidem multa de 2,00% e juros de 1,00% ao mês. Valor atualizado hoje: R$ 153,15.",
    link: "https://boleto.exemplo/123", linha_digitavel: "00190.00009 01234.567890 12345.678901 1 23450000015000", protocolo: "CMP-2026-000123",
  };
}
