/**
 * Customer reminder templates (e-mail and WhatsApp), editable by admins in Mensagens ao cliente.
 * The defaults below are used while no custom text is saved. Placeholders are replaced with plain
 * text; the e-mail is escaped and turned into paragraphs by the worker.
 */
export type MessageKey = "email_reminder" | "email_overdue" | "whatsapp_reminder" | "whatsapp_overdue"
  | "email_overdue_2" | "whatsapp_overdue_2" | "email_overdue_3" | "whatsapp_overdue_3"
  | "email_paid" | "whatsapp_paid" | "email_welcome" | "whatsapp_welcome";
export type MessageTemplate = { subject: string | null; body: string };
export const PIX_LINK_VALIDITY = "O link de pagamento vale por 7 dias.";

export function reminderTemplateKey(channel: "email" | "whatsapp", dueOn: string, today: string, stage: number | null): MessageKey {
  if (dueOn >= today) return `${channel}_reminder`;
  if (stage === 2) return `${channel}_overdue_2`;
  if (stage === 3) return `${channel}_overdue_3`;
  return `${channel}_overdue`;
}

export const MESSAGE_KEYS: { key: MessageKey; channel: "email" | "whatsapp"; label: string; hint: string }[] = [
  { key: "email_reminder", channel: "email", label: "E-mail: lembrete de vencimento", hint: "Enviado dias antes e no dia do vencimento." },
  { key: "email_overdue", channel: "email", label: "E-mail: parcela em atraso", hint: "Enviado nos dias de atraso da régua de cobrança." },
  { key: "whatsapp_reminder", channel: "whatsapp", label: "WhatsApp: lembrete de vencimento", hint: "Enviado dias antes e no dia do vencimento." },
  { key: "whatsapp_overdue", channel: "whatsapp", label: "WhatsApp: parcela em atraso", hint: "Enviado nos dias de atraso da régua de cobrança." },
  { key: "email_overdue_2", channel: "email", label: "E-mail: 2º lembrete de atraso", hint: "Segundo dia da régua de atraso (vazio = usa o texto de atraso)." },
  { key: "whatsapp_overdue_2", channel: "whatsapp", label: "WhatsApp: 2º lembrete de atraso", hint: "Segundo dia da régua de atraso." },
  { key: "email_overdue_3", channel: "email", label: "E-mail: lembretes a partir da 3ª etapa", hint: "Usado nas etapas restantes da régua de atraso." },
  { key: "whatsapp_overdue_3", channel: "whatsapp", label: "WhatsApp: lembretes a partir da 3ª etapa", hint: "Usado nas etapas restantes da régua de atraso." },
  { key: "email_paid", channel: "email", label: "E-mail: pagamento confirmado", hint: "Enviado quando uma parcela é paga." },
  { key: "whatsapp_paid", channel: "whatsapp", label: "WhatsApp: pagamento confirmado", hint: "Enviado quando uma parcela é paga." },
  { key: "email_welcome", channel: "email", label: "E-mail: boas-vindas com o carnê", hint: "Enviado ao concluir a venda, com o link do cliente." },
  { key: "whatsapp_welcome", channel: "whatsapp", label: "WhatsApp: boas-vindas com o carnê", hint: "Enviado ao concluir a venda, com o link do cliente." },
];

export const MESSAGE_PLACEHOLDERS = [
  { key: "{{nome}}", label: "primeiro nome do cliente" },
  { key: "{{valor}}", label: "valor da parcela" },
  { key: "{{vencimento}}", label: "data de vencimento" },
  { key: "{{valor_atualizado}}", label: "valor com multa e juros até hoje" },
  { key: "{{encargos}}", label: "frase sobre multa e juros (vazia antes do vencimento)" },
  { key: "{{link}}", label: "link para consultar e pagar a parcela" },
  { key: "{{link_pix}}", label: "link da compra com formas de pagamento disponíveis" },
  { key: "{{linha_digitavel}}", label: "linha digitável (vazia se não houver)" },
  { key: "{{protocolo}}", label: "protocolo da compra" },
  { key: "{{parcela}}", label: "parcela paga (confirmação)" },
  { key: "{{data_pagamento}}", label: "data do pagamento (confirmação)" },
  { key: "{{forma_pagamento}}", label: "forma do pagamento (confirmação)" },
  { key: "{{saldo}}", label: "o que ainda está em aberto e a próxima parcela (confirmação)" },
  { key: "{{link_comprovante}}", label: "link do comprovante para imprimir ou salvar (confirmação)" },
  { key: "{{loja}}", label: "loja (boas-vindas)" },
  { key: "{{link_cliente}}", label: "link do carnê do cliente (boas-vindas)" },
  { key: "{{link_app}}", label: "endereço do app do cliente (boas-vindas)" },
  { key: "{{credor}}", label: "razão social do credor homologado (cobrança)" },
  { key: "{{cnpj}}", label: "CNPJ do credor homologado (cobrança)" },
  { key: "{{contato}}", label: "canal de atendimento (cobrança)" },
] as const;

export const DEFAULT_MESSAGES: Record<MessageKey, MessageTemplate> = {
  email_reminder: {
    subject: "Lembrete: sua parcela vence em {{vencimento}}",
    body: "Olá, {{nome}}.\n\nA parcela da sua compra vence em {{vencimento}}.\n\nValor: {{valor}}\n\nLinha digitável: {{linha_digitavel}}\n\nProtocolo: {{protocolo}}\n\nSe você já pagou, desconsidere este lembrete.",
  },
  email_overdue: {
    subject: "Parcela em atraso: venceu em {{vencimento}}",
    body: "Olá, {{nome}}.\n\nA parcela da sua compra venceu em {{vencimento}} e ainda consta em aberto.\n\nValor: {{valor}}\n\n{{encargos}}\n\nLinha digitável: {{linha_digitavel}}\n\nProtocolo: {{protocolo}}\n\nSe você já pagou, desconsidere este lembrete.",
  },
  whatsapp_reminder: {
    subject: null,
    body: "Olá, {{nome}}!\n\nLembrete CredCompras: sua parcela de {{valor}} vence em {{vencimento}}.\n\nAcesse: {{link}}\n\nLinha digitável: {{linha_digitavel}}\n\nProtocolo: {{protocolo}}\n\nSe você já pagou, desconsidere este lembrete.",
  },
  whatsapp_overdue: {
    subject: null,
    body: "Olá, {{nome}}!\n\nLembrete CredCompras: sua parcela de {{valor}} venceu em {{vencimento}} e ainda consta em aberto.\n\n{{encargos}}\n\nAcesse: {{link}}\n\nLinha digitável: {{linha_digitavel}}\n\nProtocolo: {{protocolo}}\n\nSe você já pagou, desconsidere este lembrete.",
  },
  email_overdue_2: {
    subject: "Segundo aviso: parcela em atraso desde {{vencimento}}",
    body: "Olá, {{nome}}.\n\nAinda não identificamos o pagamento da parcela que venceu em {{vencimento}}.\n\nValor atualizado hoje: {{valor_atualizado}}.\n\nLinha digitável: {{linha_digitavel}}\n\nPara pedir ajuda, abra Atendimento no app da CredCompras.\n\nProtocolo: {{protocolo}}",
  },
  whatsapp_overdue_2: {
    subject: null,
    body: "Olá, {{nome}}! Ainda não identificamos o pagamento da sua parcela que venceu em {{vencimento}}. Valor atualizado hoje: {{valor_atualizado}}.\n\nConsulte a parcela: {{link}}\n\nPara pedir ajuda, abra Atendimento no app da CredCompras.\n\nProtocolo: {{protocolo}}",
  },
  email_overdue_3: {
    subject: "Parcela em atraso desde {{vencimento}}",
    body: "Olá, {{nome}}.\n\nA parcela da sua compra está em atraso desde {{vencimento}}. Valor atualizado hoje: {{valor_atualizado}}.\n\nPara pedir ajuda ou conversar sobre um acordo, abra Atendimento no app da CredCompras.\n\nLinha digitável: {{linha_digitavel}}\n\nProtocolo: {{protocolo}}",
  },
  whatsapp_overdue_3: {
    subject: null,
    body: "Olá, {{nome}}. Sua parcela está em atraso desde {{vencimento}}. Valor atualizado hoje: {{valor_atualizado}}.\n\nPara pedir ajuda ou conversar sobre um acordo, abra Atendimento no app da CredCompras.\n\nConsulte a parcela: {{link}}\n\nProtocolo: {{protocolo}}",
  },
  email_paid: {
    subject: "Pagamento recebido: {{parcela}}",
    body: "Olá, {{nome}}.\n\nRecebemos o pagamento da {{parcela}} da sua compra. Obrigado!\n\nValor pago: {{valor}}\nPago em: {{data_pagamento}}\nForma: {{forma_pagamento}}\n\n{{saldo}}\n\nComprovante para imprimir ou salvar: {{link_comprovante}}\n\nProtocolo: {{protocolo}}",
  },
  whatsapp_paid: {
    subject: null,
    body: "Olá, {{nome}}! Recebemos o pagamento da {{parcela}} da sua compra. Obrigado!\n\nValor pago: {{valor}}\nPago em: {{data_pagamento}}\n\n{{saldo}}\n\nComprovante: {{link_comprovante}}\n\nProtocolo: {{protocolo}}",
  },
  email_welcome: {
    subject: "Seu carnê da compra na {{loja}}",
    body: "Olá, {{nome}}.\n\nSua compra na {{loja}} foi aprovada no crediário CredCompras. Pelo link abaixo você vê as parcelas, os boletos e aceita o contrato:\n\n{{link_cliente}}\n\nEste link é pessoal. Você também pode acompanhar tudo no app do cliente: entre com o seu CPF em {{link_app}}.\n\nProtocolo: {{protocolo}}",
  },
  whatsapp_welcome: {
    subject: null,
    body: "Olá, {{nome}}! Sua compra na {{loja}} foi aprovada no crediário CredCompras.\n\nVeja suas parcelas, boletos e o contrato: {{link_cliente}}\n\nO link é pessoal, não compartilhe. App do cliente (entre com seu CPF): {{link_app}}\n\nProtocolo: {{protocolo}}",
  },
};

export type MessageValues = {
  nome: string; valor: string; vencimento: string; valor_atualizado: string; encargos: string;
  link: string; linha_digitavel: string; protocolo: string; parcela?: string; loja?: string; link_cliente?: string; link_app?: string; link_pix?: string;
  credor?: string; cnpj?: string; contato?: string;
  data_pagamento?: string; forma_pagamento?: string; saldo?: string; link_comprovante?: string;
};

/**
 * Replaces the placeholders. Lines whose only content was an empty placeholder (e.g. no digitable
 * line) are dropped, and runs of blank lines collapse, so optional data never leaves "Linha: ".
 */
export function renderMessage(text: string, values: MessageValues) {
  values = { credor: "", cnpj: "", contato: "", ...values };
  const lines = text.replace(/\r\n/g, "\n").split("\n").flatMap((line) => {
    const used = [...line.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1] as keyof MessageValues);
    const filled = line.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => name in values ? values[name as keyof MessageValues] ?? "" : whole);
    if (used.length && used.every((name) => name in values && !values[name])) return [];
    return [filled];
  });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function renderCustomerMessageBody(key: MessageKey, text: string, values: MessageValues) {
  let body = renderMessage(text, values);
  const append = (value: string | undefined, label = "") => {
    if (value && !body.includes(value)) body = [body, `${label}${value}`].filter(Boolean).join("\n\n");
  };

  if (key.endsWith("_welcome")) {
    append(values.link_cliente);
  } else if (key.endsWith("_paid")) {
    append(values.parcela, "Pagamento de ");
    append(values.valor, "Valor recebido: ");
    append(values.saldo);
    append(values.link_comprovante, "Comprovante: ");
  } else {
    if (key.includes("_overdue")) append(values.valor_atualizado, "Valor atualizado hoje: ");
    else append(values.valor, "Valor: ");
    append(values.link);
    append(values.link_pix, "Consulte os pagamentos: ");
    if (values.link_pix) append(PIX_LINK_VALIDITY);
  }
  append(values.protocolo, "Protocolo: ");
  return body;
}

export function sampleValues(): MessageValues {
  return {
    nome: "Maria", valor: "R$ 150,00", vencimento: "10 de dezembro de 2026", valor_atualizado: "R$ 153,15",
    encargos: "Após o vencimento incidem multa de 2,00% e juros de 1,00% ao mês. Valor atualizado hoje: R$ 153,15.",
    link: "https://boleto.exemplo/123", linha_digitavel: "00190.00009 01234.567890 12345.678901 1 23450000015000", protocolo: "CMP-2026-000123",
    parcela: "parcela 2/6", data_pagamento: "29/11/2026", forma_pagamento: "boleto ou Pix",
    saldo: "Ainda em aberto: 4 parcelas, R$ 600,00. Próxima: R$ 150,00 em 10/01/2027.", link_comprovante: "https://crediario.exemplo/recibo/abc", loja: "Ótica Central", link_cliente: "https://crediario.exemplo/c/abc", link_pix: "https://crediario.exemplo/pagar/abc", link_app: "https://crediario.exemplo/cliente",
    credor: "Credor de exemplo", cnpj: "00.000.000/0000-00", contato: "sac@example.invalid",
  };
}
