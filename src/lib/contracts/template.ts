/** Placeholders filled by the database (private.render_contract) when the contract is generated. */
export const CONTRACT_PLACEHOLDERS: { key: string; label: string }[] = [
  { key: "{{cliente}}", label: "nome completo do cliente" },
  { key: "{{cpf}}", label: "CPF do cliente" },
  { key: "{{endereco_cliente}}", label: "endereço do cliente" },
  { key: "{{loja}}", label: "razão social (ou nome) da loja" },
  { key: "{{documento_loja}}", label: "CNPJ ou CPF da loja" },
  { key: "{{endereco_loja}}", label: "endereço da loja" },
  { key: "{{credora}}", label: "razão social da CredMaisPay (Contato no carnê)" },
  { key: "{{documento_credora}}", label: "CNPJ da CredMaisPay" },
  { key: "{{endereco_credora}}", label: "endereço da CredMaisPay" },
  { key: "{{contato_credora}}", label: "telefone e e-mail de atendimento" },
  { key: "{{protocolo}}", label: "protocolo da venda" },
  { key: "{{produto}}", label: "produto ou descrição" },
  { key: "{{valor_venda}}", label: "preço à vista" },
  { key: "{{entrada}}", label: "valor da entrada" },
  { key: "{{valor_financiado}}", label: "valor financiado" },
  { key: "{{acrescimo_total}}", label: "acréscimo total do parcelamento" },
  { key: "{{taxa_mensal}}", label: "taxa efetiva ao mês (CET)" },
  { key: "{{taxa_anual}}", label: "taxa efetiva ao ano (CET)" },
  { key: "{{parcelas}}", label: "quantidade de parcelas" },
  { key: "{{frequencia}}", label: "periodicidade (mensal, quinzenal, semanal)" },
  { key: "{{total_parcelas}}", label: "soma das parcelas" },
  { key: "{{total_a_prazo}}", label: "total a prazo (entrada + parcelas)" },
  { key: "{{vencimentos}}", label: "lista de vencimentos e valores" },
  { key: "{{multa}}", label: "multa por atraso" },
  { key: "{{juros}}", label: "juros de mora ao mês" },
  { key: "{{data}}", label: "data de geração" },
];

/**
 * Starting model only. It is not legal advice: the administrator must review it with a lawyer
 * before using it with customers.
 */
export const DEFAULT_CONTRACT_TEMPLATE = `CONTRATO DE COMPRA A PRAZO — Protocolo {{protocolo}} — {{data}}

LOJA (vendedora e credora): {{loja}}, {{documento_loja}}, {{endereco_loja}}.
CLIENTE: {{cliente}}, CPF {{cpf}}, {{endereco_cliente}}.
ADMINISTRADORA: {{credora}}, {{documento_credora}}, {{endereco_credora}}, atendimento {{contato_credora}}. Recebe e cobra as parcelas em nome da LOJA.

1. COMPRA. O CLIENTE comprou da LOJA "{{produto}}". Entrega, garantia e troca são responsabilidade da LOJA.

2. VALORES
Preço à vista: {{valor_venda}}
Entrada: {{entrada}}
Valor parcelado: {{valor_financiado}}
Acréscimo do parcelamento: {{acrescimo_total}}
Taxa efetiva: {{taxa_mensal}} ao mês ({{taxa_anual}} ao ano). Não há outras tarifas.
Parcelas: {{parcelas}} {{frequencia}}(is), total de {{total_parcelas}}
Total a prazo (entrada + parcelas): {{total_a_prazo}}
Vencimentos: {{vencimentos}}

3. PAGAMENTO. Por boleto ou Pix enviados no link pessoal do CLIENTE. Pagar à ADMINISTRADORA quita a parcela. Se o boleto não chegar, peça antes do vencimento.

4. ATRASO. Multa de {{multa}} e juros de {{juros}}, proporcionais aos dias. Após 30 dias de atraso, as parcelas seguintes podem ser cobradas de uma vez (com desconto do acréscimo) e o nome pode ser incluído no SPC/Serasa, com aviso prévio. A cobrança será feita sem constrangimento.

5. PAGAMENTO ANTECIPADO. O CLIENTE pode adiantar parcelas ou quitar tudo com desconto proporcional do acréscimo.

6. DESISTÊNCIA. Compra feita fora da loja (internet, telefone ou em casa) pode ser desfeita em até 7 dias.

7. CONTATO E DADOS. O CLIENTE autoriza lembretes e avisos por WhatsApp, SMS, e-mail e telefone. Seus dados são usados só para análise, formalização e cobrança desta compra, conforme a Política de Privacidade (LGPD).

8. ACEITE. Aceito pelo link pessoal com o nome completo. Ficam registrados data, hora, IP e o código do texto, que valem como assinatura eletrônica. O CLIENTE pode baixar este contrato em PDF no link. Foro do domicílio do CLIENTE.`;
