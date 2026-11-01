/** Placeholders filled by the database (private.render_contract) when the contract is generated. */
export const CONTRACT_PLACEHOLDERS: { key: string; label: string }[] = [
  { key: "{{cliente}}", label: "nome completo do cliente" },
  { key: "{{cpf}}", label: "CPF do cliente" },
  { key: "{{loja}}", label: "razão social (ou nome) da loja" },
  { key: "{{credora}}", label: "razão social da CredMaisPay (Contato no carnê)" },
  { key: "{{protocolo}}", label: "protocolo da venda" },
  { key: "{{produto}}", label: "produto ou descrição" },
  { key: "{{valor_venda}}", label: "valor da venda" },
  { key: "{{entrada}}", label: "valor da entrada" },
  { key: "{{parcelas}}", label: "quantidade de parcelas" },
  { key: "{{total_parcelas}}", label: "total das parcelas" },
  { key: "{{vencimentos}}", label: "lista de vencimentos e valores" },
  { key: "{{multa}}", label: "multa por atraso" },
  { key: "{{juros}}", label: "juros de mora ao mês" },
  { key: "{{data}}", label: "data de geração" },
];

/**
 * Starting model only. It is not legal advice: the administrator must review it with a lawyer
 * before using it with customers.
 */
export const DEFAULT_CONTRACT_TEMPLATE = `TERMO DE ADESÃO AO CREDIÁRIO

Protocolo: {{protocolo}} — Data: {{data}}

CLIENTE: {{cliente}}, CPF {{cpf}}.
CREDORA: {{credora}}, beneficiária dos boletos e responsável pela cobrança.
LOJA VENDEDORA: {{loja}}.

1. OBJETO. O CLIENTE adquiriu da LOJA VENDEDORA o produto/serviço "{{produto}}", no valor de {{valor_venda}}, com entrada de {{entrada}} e o saldo financiado em {{parcelas}} parcela(s), totalizando {{total_parcelas}}.

2. PAGAMENTO. As parcelas serão pagas à CREDORA por boleto, Pix ou outro meio que ela indicar, nos seguintes vencimentos: {{vencimentos}}.

3. ATRASO. O pagamento após o vencimento sujeita o CLIENTE a multa de {{multa}} e juros de mora de {{juros}}, proporcionais aos dias de atraso.

4. COMUNICAÇÕES. O CLIENTE autoriza o envio de lembretes e avisos de cobrança por e-mail e WhatsApp nos contatos informados.

5. DADOS PESSOAIS. Os dados do CLIENTE são tratados para análise de crédito, formalização e cobrança desta compra, conforme a legislação de proteção de dados.

6. ACEITE. O CLIENTE declara ter lido este termo e o aceita eletronicamente, ficando registrados data, hora, endereço IP e a versão do texto aceito.

[MODELO INICIAL — REVISE COM O JURÍDICO ANTES DE USAR]`;
