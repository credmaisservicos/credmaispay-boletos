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
export const DEFAULT_CONTRACT_TEMPLATE = `CONTRATO DE COMPRA E VENDA A PRAZO (CREDIÁRIO)
Protocolo {{protocolo}} — emitido em {{data}}

PARTES
VENDEDORA E CREDORA: {{loja}}, {{documento_loja}}, com endereço em {{endereco_loja}} ("LOJA").
COMPRADOR: {{cliente}}, CPF {{cpf}}, residente em {{endereco_cliente}} ("CLIENTE").
ADMINISTRADORA DO CREDIÁRIO: {{credora}}, {{documento_credora}}, atendimento: {{contato_credora}} ("CREDMAISPAY"), que atua em nome e por conta da LOJA na análise, emissão de boletos, recebimento e cobrança deste contrato.

1. OBJETO
1.1. O CLIENTE compra da LOJA o produto ou serviço "{{produto}}" e paga parte do preço em parcelas, nas condições deste contrato.
1.2. A entrega do produto, a garantia, a troca e a assistência técnica são de responsabilidade da LOJA, nos termos do Código de Defesa do Consumidor.

2. PREÇO E CONDIÇÕES DE PAGAMENTO (informações do art. 52 do CDC)
2.1. Preço à vista: {{valor_venda}}.
2.2. Entrada: {{entrada}}.
2.3. Valor financiado (preço à vista menos a entrada): {{valor_financiado}}.
2.4. Acréscimo total pelo pagamento a prazo: {{acrescimo_total}}.
2.5. Taxa efetiva: {{taxa_mensal}} ao mês e {{taxa_anual}} ao ano (custo efetivo total calculado sobre os vencimentos abaixo; não há tarifas, seguros ou outros encargos além dos aqui informados).
2.6. Número e periodicidade das parcelas: {{parcelas}} parcela(s) {{frequencia}}(is), somando {{total_parcelas}}.
2.7. Total a pagar a prazo (entrada mais parcelas): {{total_a_prazo}}.
2.8. Vencimentos e valores: {{vencimentos}}.

3. FORMA DE PAGAMENTO
3.1. As parcelas serão pagas por boleto bancário, Pix ou outro meio indicado pela CREDMAISPAY, que recebe em nome da LOJA. O pagamento feito à CREDMAISPAY quita a parcela perante a LOJA.
3.2. O CLIENTE acompanha parcelas, boletos e pagamentos pelo link pessoal enviado por WhatsApp ou e-mail. Se não receber o boleto, deve pedi-lo pelos canais de atendimento antes do vencimento; a falta do boleto não adia o vencimento.
3.3. Vencimento em dia sem expediente bancário pode ser pago no primeiro dia útil seguinte, sem encargos.

4. ENTRADA
4.1. Quando houver entrada, ela é paga por Pix à CREDMAISPAY. A venda e as parcelas valem a partir da conclusão da venda; a falta de pagamento da entrada permite à LOJA cancelar a venda, com a devolução do produto.

5. ATRASO
5.1. A parcela paga depois do vencimento terá MULTA DE {{multa}} sobre o valor em atraso e JUROS DE MORA DE {{juros}}, proporcionais aos dias de atraso, além de correção monetária pelo IPCA quando o atraso passar de 30 dias.
5.2. Não são cobradas outras tarifas pelo atraso, nem honorários de advogado na cobrança amigável.

6. PAGAMENTO ANTECIPADO
6.1. O CLIENTE pode antecipar uma ou mais parcelas, ou quitar todo o saldo, com REDUÇÃO PROPORCIONAL DO ACRÉSCIMO (art. 52, §2º, do CDC). Basta pedir o valor atualizado pelos canais de atendimento.

7. COBRANÇA
7.1. O CLIENTE autoriza o envio de lembretes antes e depois do vencimento por WhatsApp, SMS, e-mail e ligação, nos contatos informados.
7.2. A cobrança será feita sem expor o CLIENTE ao ridículo, sem constrangimento ou ameaça (art. 42 do CDC), em dias e horários comerciais.
7.3. O CLIENTE deve manter seus contatos e endereço atualizados.

8. INADIMPLÊNCIA E CADASTROS DE PROTEÇÃO AO CRÉDITO
8.1. Se uma parcela ficar em atraso por mais de [30] dias, a LOJA poderá considerar vencidas as parcelas seguintes e cobrar o saldo devedor, com o abatimento do acréscimo das parcelas antecipadas.
8.2. A LOJA ou a CREDMAISPAY poderão, depois de [30] dias de atraso, incluir o débito em cadastros de proteção ao crédito (SPC, Serasa ou similares), que enviarão comunicação prévia ao CLIENTE (art. 43, §2º, do CDC). O registro será retirado em até 5 dias úteis após o pagamento.
8.3. As partes poderão fazer acordo de renegociação; o acordo substitui as parcelas renegociadas.

9. DIREITO DE ARREPENDIMENTO
9.1. Quando a compra for feita fora do estabelecimento da LOJA (internet, telefone ou em domicílio), o CLIENTE pode desistir em até 7 dias da assinatura ou do recebimento do produto (art. 49 do CDC), com a devolução dos valores pagos.

10. CANCELAMENTO DA VENDA
10.1. Se a venda for cancelada (desistência permitida, defeito não solucionado ou acordo entre as partes), as parcelas em aberto são canceladas e os valores pagos são devolvidos ou compensados conforme o caso.

11. DADOS PESSOAIS
11.1. Os dados do CLIENTE são tratados pela LOJA e pela CREDMAISPAY para análise de crédito, formalização, emissão de boletos, cobrança, prevenção a fraudes e cumprimento de obrigações legais (Lei 13.709/2018, art. 7º, incisos II, V, IX e X), conforme a Política de Privacidade disponível no link do cliente.
11.2. O CLIENTE pode pedir acesso, correção e informações sobre o uso dos seus dados pelo e-mail de privacidade informado na Política.

12. ACEITE ELETRÔNICO
12.1. Este contrato é aceito eletronicamente pelo link pessoal do CLIENTE, com a digitação do nome completo. Ficam registrados data, hora, endereço IP, navegador e o código de integridade do texto, que valem como assinatura eletrônica (MP 2.200-2/2001, art. 10, §2º, e Lei 14.063/2020).
12.2. O CLIENTE pode baixar uma cópia deste contrato em PDF no mesmo link, a qualquer tempo.

13. DISPOSIÇÕES FINAIS
13.1. Tolerar um atraso não altera este contrato.
13.2. Fica eleito o foro do domicílio do CLIENTE.

Declaro que li este contrato, recebi as informações de preço, taxa e total a pagar antes de aceitar, e concordo com seus termos.`;
