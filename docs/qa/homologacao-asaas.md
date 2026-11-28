# Homologação financeira com o Asaas

Em 28/11 às 06h49 de Brasília, o agendador de homologação recebeu a chamada que faltava para processar a fila do Asaas Sandbox. A fila estava vazia antes da alteração. O disparo automático das 06h50m06s atualizou o registro do worker com zero eventos e zero falhas. A configuração do agendador anterior foi preservada no diretório de rollback do release.

## Estado atual

Em 27/11/2026, o staging executou as provas abaixo na conta Asaas sandbox, com o app `58336b5f0a40` e vendas sintéticas. O teste de troca de cartão e Pix da loja passou em 15 de 15 verificações. O recorte de cancelamento, acordo e reentrega do webhook passou em 12 de 12. As lojas e matrículas de teste foram desativadas e os registros financeiros foram preservados. [STATUS da entrega](../prompts-entrega/STATUS.md)

Em nova consulta somente leitura de 27/11/2026, a conta de sandbox retornou `bankAccountInfo=APPROVED`. A transferência vinculada ao teste continuava `PENDING` e sem identificador Pix de ponta a ponta. A recuperação do QR de uma cobrança sintética existente retornou HTTP 400. Em produção, o indicador geral da conta retornou `APPROVED` e os dados bancários retornaram `PENDING`.

Às 03h52 de Brasília de 28/11/2026, uma consulta pontual retornou HTTP 200 nos dois ambientes. O sandbox informou aprovação nos quatro indicadores. Na conta de produção, dados comerciais, documentação e situação geral estavam aprovados. Os dados bancários retornaram `bankAccountInfo=PENDING`. [Situação cadastral no Asaas](https://docs.asaas.com/reference/consultar-situacao-cadastral-da-conta)

Às 05h53, 07h13, 09h28, 10h15, 10h53 e 11h37 de Brasília, a consulta pontual repetiu HTTP 200 e os mesmos indicadores nos dois ambientes. O Asaas define `bankAccountInfo=PENDING` como dados bancários ainda por enviar. O teste de repasse real depende do cadastro bancário feito pelo responsável da conta. [Interpretação dos indicadores do Asaas](https://docs.asaas.com/reference/consultar-situacao-cadastral-da-conta)

Na nova conferência de 28/11, sandbox e produção retornaram HTTP 200. Os quatro indicadores do sandbox estavam aprovados. Em produção, apenas os dados bancários continuavam pendentes.

Na conferência das assinaturas de webhook, cada conta apresentou um endpoint do projeto ativo e sem interrupção. Acrescentamos `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_CHARGEBACK_DISPUTE` e `PAYMENT_AWAITING_CHARGEBACK_REVERSAL` primeiro no sandbox e depois em produção. A leitura de confirmação registrou 25 eventos no sandbox e 13 em produção, com as inscrições anteriores preservadas e os dois endpoints ativos. Ambos responderam HTTP 401 ao teste de requisição sem assinatura. [Listar webhooks](https://docs.asaas.com/reference/list-webhooks) · [Atualizar webhook](https://docs.asaas.com/reference/atualizar-webhook-existente)

Uma cobrança de cartão fictícia no sandbox confirmou o transporte e o processamento de `PAYMENT_CHARGEBACK_REQUESTED` e `PAYMENT_CHARGEBACK_DISPUTE`. A vitória simulada levou o chargeback a `REVERSED` e gerou outra entrega de `PAYMENT_CONFIRMED`. O evento `PAYMENT_AWAITING_CHARGEBACK_REVERSAL` ficou inscrito e segue sem entrega observada neste cenário. A cobrança foi criada no provedor para a prova de transporte. O app registrou os eventos como `untracked`. [Cartões de teste](https://docs.asaas.com/docs/testando-pagamento-com-cart%25C3%25A3o-de-cr%25C3%25A9dito) · [Simular vitória no sandbox](https://docs.asaas.com/reference/simular-vitoria-chargeback)

Em 28/11 às 07h19 de Brasília, a prova usou uma cobrança de cartão já criada no sandbox para a entrada de uma loja fictícia, com valor e referência conferidos no provedor e no app. A solicitação de chargeback e a contestação chegaram pelos webhooks reais do sandbox. Cada evento gerou um registro em revisão vinculado à venda e um evento de auditoria pelo valor correto. A entrada continuou quitada com a data original e os repasses conservaram os valores.

Depois da vitória simulada, o Asaas retornou `REVERSED`. O app classificou a nova entrega de `PAYMENT_CONFIRMED` como repetida e o banco confirmou zero novos repasses para a venda. A sessão de operador com MFA nativo conferiu que a ocorrência encerrada saiu da fila aberta de Conciliação. O evento `PAYMENT_AWAITING_CHARGEBACK_REVERSAL` segue sem entrega observada. [Solicitação de chargeback no sandbox](https://docs.asaas.com/reference/simular-inicio-chargeback) · [Contestação](https://docs.asaas.com/reference/simular-contestacao-chargeback) · [Vitória simulada](https://docs.asaas.com/reference/simular-vitoria-chargeback)

Em 28/11 às 07h28, a equipe inseriu em homologação um aviso sintético de recebimento pendente para uma entrada já comprovada no Asaas Sandbox. Uma sessão de Financeiro com MFA nativo reprocessou o aviso pela tela. O app consultou o Asaas e encerrou a ocorrência como `duplicate`, com um evento de auditoria. O banco manteve a data da baixa, o recibo e os repasses. A conta sintética, o vínculo e as sessões foram desativados. A observação da ordem de chegada de um aviso real antes da confirmação do Asaas segue pendente.

## Reemissão de Pix e confirmação de estorno

Em 28/11/2026, na versão `b89429162f3e`, o portal registrou o aceite e o PDF de uma venda sintética. O Asaas Sandbox criou a cobrança de R$ 12,00 e devolveu HTTP 400 `invalid_action` ao consultar o QR. No fluxo autenticado do Financeiro com MFA, as duas novas solicitações voltaram com `entrada-uncertain`. A venda conservou uma operação e um registro no histórico da cobrança, com zero baixa e zero repasse. O cancelamento pelo aplicativo confirmou no Asaas o encerramento da cobrança. A unidade de teste foi desativada, o link foi revogado e as sessões foram encerradas. A reemissão aguarda a primeira entrega do QR Pix pelo sandbox. [Consulta do QR](https://docs.asaas.com/reference/obter-qr-code-para-pagamentos-via-pix) · [Vencimento no sandbox](https://docs.asaas.com/reference/forcar-vencimento)

Uma cobrança Pix já recebida, com parcela baixada e estorno integral de teste solicitado, estava em `AWAITING_CRITICAL_ACTION_AUTHORIZATION`. A chamada oficial de confirmação do estorno no sandbox voltou com HTTP 400 `invalid_action`. A reconsulta manteve o estado do estorno. O banco manteve a baixa da parcela, o recibo e os totais de repasse. [Confirmar estorno no sandbox](https://docs.asaas.com/reference/confirmar-estorno)

## Mensalidades da rede e fila de webhooks

Em 28/11/2026, o piloto do Pix conjunto foi ligado apenas para uma matriz fictícia e sua filial em homologação. A sessão da loja usou o segundo fator nativo. O app reservou duas mensalidades que somavam R$ 11,00 e o Asaas Sandbox gerou uma cobrança PIX pelo total. A consulta ao QR retornou HTTP 400 com `invalid_action`, mesmo com uma chave ativa confirmada na conta de teste. Em duas tentativas, o app confirmou o encerramento no Asaas e liberou as duas mensalidades. O piloto voltou a ficar desligado. As contas e unidades de teste foram desativadas e os registros do sandbox foram preservados. A exposição do código Pix e a baixa conjunta continuam pendentes da liberação do QR pelo Asaas. [Consulta do QR](https://docs.asaas.com/reference/obter-qr-code-para-pagamentos-via-pix)

A fila de webhooks foi exercitada no Asaas Sandbox com uma cobrança sintética já confirmada pelo provedor. O endpoint recusou a tentativa sem assinatura com HTTP 401, gravou o evento assinado antes de responder e manteve um único registro durante a repetição concorrente. O worker consultou o Asaas e concluiu o evento sem repetir a baixa. A prova registrou uma conclusão, zero falhas e o resultado financeiro `duplicate`. A repetição posterior também retornou duplicidade. O teste usou um worker temporário e o piloto regular permaneceu desligado.

## Aprovação dupla e recuperação no banco de homologação

Em 28/11/2026, dez ensaios do commit `6387add79f79` passaram no PostgreSQL de homologação. Cada cenário usou registros sintéticos em transação revertida. A configuração original foi conferida depois de cada reversão.

- Aprovação dupla de antecipação, baixa por perda, baixa manual e configurações financeiras. O banco rejeitou a aprovação da própria solicitação e exigiu a confirmação recente aplicável.
- Confirmação recente para política de crédito e vigência de tarifas.
- Estornos de parcelas, corrida entre cancelamento e repasse, recuperação de transferência pendente e recuperação de cobranças sem duplicar a baixa.

A conferência encontrou o limite monetário da aprovação dupla sem valor configurado em homologação e produção. No ensaio, o limite foi definido dentro da transação para testar a regra. Os estornos que exigem duas aprovações continuaram sujeitos a essa regra sem valor configurado. A homologação financeira real permanece nas etapas com o Asaas abaixo.

## Preparar a execução

1. Use o mesmo commit do release em homologação, com Supabase isolado, fixtures sintéticas, Asaas sandbox e credenciais próprias. Confira o destino do webhook, `/api/ready` e o ambiente efetivo na tela do Asaas antes de emitir a primeira cobrança. [Ambiente de homologação](../release/homologacao.md) · [Configuração da integração](../integrations/asaas.md)
2. Crie uma venda por cenário, com protocolo rastreável, contrato aceito e entrada quando o cenário precisar dela. Use um perfil financeiro para operação e um perfil de loja para conferência. Configure destino de teste para antecipação.
3. Depois de concluir o sandbox, use uma operação controlada com valores e destinatários aprovados para as etapas permitidas em produção. Use o procedimento de backup e rollback do release e interrompa a rodada diante de qualquer baixa, cobrança ou transferência em duplicidade.

## Etapas e critérios de aceite

| Etapa | Execução e evidência esperada | Sandbox | Produção controlada |
| --- | --- | --- | --- |
| Boleto | Emitir, abrir PDF, conferir vencimento, valor e linha digitável no app e no Asaas. | Validado com o boleto do acordo. | Pendente |
| Pix e cartão | Gerar entrada e parcela, receber pelo fluxo de teste do Asaas e conferir a baixa. | Pix da entrada e da parcela, Pix pago pela loja e cartão na entrada validados. | Pendente |
| Reemissão | Confirmar o encerramento do Pix vencido e uma única substituição em solicitações repetidas. | A troca de Pix do cliente para cartão e para Pix da loja foi validada em rodada anterior. Na rodada de 28/11, HTTP 400 na consulta ao primeiro QR impediu o teste de vencimento. Duas tentativas autenticadas conservaram uma cobrança, cancelada depois pelo app. | Pendente |
| Webhook e baixa | Conferir confirmação, recebimento, baixa e tarifa. Uma reentrega do mesmo evento mantém o saldo e a baixa. | Baixa e tarifa verificadas. O runner reapresentou o mesmo identificador de um evento real de recebimento do acordo. O app respondeu `duplicate` e conservou uma única baixa. | Pendente |
| Cancelamento | Cancelar venda com cobranças abertas, conferir as cobranças no Asaas e o estado da venda e parcelas no app. | Validado com boleto aberto. O Asaas retornou a cobrança cancelada e o app cancelou a venda e as três parcelas. | Pendente |
| Acordo | Criar acordo com boleto antigo, conferir o cancelamento antes de gerar cobrança do acordo e receber uma parcela do acordo. | Validado. Boleto antigo encerrado, boleto do acordo emitido e parcela baixada pelo webhook. | Pendente |
| Cancelamento do acordo | Encerrar o boleto do acordo no Asaas antes de restaurar a parcela original. | Validado no app `721e1542773b` com a migration 476. | Pendente |
| Quitação e Pix em lote | Para vendas separadas, substituir cobranças rastreadas, conferir o total e pagar. Conferir a baixa de cada parcela incluída. | Emissão e baixa das parcelas verificadas nos dois fluxos. A prova de substituição de boleto nesses fluxos segue no teste local. | Pendente |
| Antecipação | Iniciar envio, conferir valor e destino, acompanhar até `DONE` e conferir a entrada no destino de teste e o extrato da loja. | Envio aprovado e transferência criada. O Asaas retorna `PENDING`, sem identificador fim a fim. | Pendente. A conta retorna `bankAccountInfo=PENDING`. |
| Estorno | Usar cenário permitido pelo provedor e conferir o evento, a conciliação e o histórico da baixa original. | Pix pago e solicitação registrada. A confirmação no sandbox retornou HTTP 400 e conservou `AWAITING_CRITICAL_ACTION_AUTHORIZATION`. A baixa original, o recibo e os repasses ficaram preservados. | Pendente |
| Contestação | Usar os eventos do provedor e conferir o vínculo com a cobrança. | Solicitação, disputa e vitória verificadas com uma entrada já paga. A fila de Conciliação retirou o alerta resolvido e as baixas e os repasses foram preservados. O evento intermediário de reversão segue sem entrega observada. | Pendente |
| Aviso divergente | Reconsultar um recebimento pendente. Conferir o resultado, a baixa e a auditoria. | Aviso sintético reprocessado no app com consulta real ao Asaas Sandbox, preservação da baixa e auditoria. A ordem de chegada do aviso original e da confirmação segue pendente. | Pendente |

Para cada linha, registre data e hora de Brasília, ambiente, commit, protocolo fictício, referências mascaradas do provedor, estado inicial, estado final, identificador do registro de auditoria e responsável. Guarde evidências com chaves, links privados, identificadores completos de pagamento e dados pessoais ocultos. Quando uma etapa depender de habilitação do Asaas, registre a capacidade pendente e a referência do chamado.

## Pix Automático pelo cliente após o pagamento da entrada

A Jornada 3 da API do Asaas exige um primeiro pagamento por `immediateQrCode` e confirmação de autorização pelo banco do pagador. A FAQ prevê manter o pagamento já recebido e iniciar uma nova autorização no próximo ciclo com o valor da cobrança desse ciclo. Para a CredMaisPay, isso significa usar o QR composto para pagar uma parcela existente em aberto e autorizar os ciclos seguintes, preservando a entrada quitada. No modo `MANUAL`, a CredMaisPay continua responsável por emitir cada cobrança recorrente. A Jornada 4 é uma oferta vinculada a uma assinatura nova e gera cobranças pela assinatura do Asaas. [Criação de autorização e OpenAPI](https://docs.asaas.com/reference/criar-uma-autorizacao-pix-automatico.md) · [FAQ do Pix Automático](https://docs.asaas.com/docs/faq-2) · [Modo manual](https://docs.asaas.com/docs/pix-automatico-implementacao) · [Oferta em assinaturas](https://docs.asaas.com/docs/oferta-autom%C3%A1tica-de-pix-autom%C3%A1tico-em-assinaturas-via-api)

A conciliação atual vincula o QR inicial à entrada da venda. O webhook de autorização do Asaas documenta `immediateQrCode.conciliationIdentifier`, e a referência da cobrança descreve `pixQrCodeId` para QR estático. As fontes consultadas deixam em aberto a correspondência entre os dois campos na cobrança inicial da Jornada 3. A nova emissão também depende de uma reserva durável da parcela enquanto houver criação incerta ou um QR utilizável. Essa reserva precisa impedir cobranças concorrentes mesmo após expirar a reserva curta do processamento. [Início da autorização atual](../../src/lib/bank/pix-automatic.ts) · [Conciliação atual](../../src/lib/bank/asaas-webhook.ts) · [Reserva de Pix avulso](../../supabase/migrations/202611230260_installment_pix_manual_boleto_guard.sql) · [Eventos do Pix Automático](https://docs.asaas.com/docs/eventos-para-pix-autom%C3%A1tico) · [Referência da cobrança](https://docs.asaas.com/reference/recuperar-uma-unica-cobranca.md)

O app agora mostra apenas a situação registrada de uma autorização existente na compra do titular, com contrato aceito e no ambiente Asaas selecionado. O teste local de isolamento confirma o retorno do estado sem expor QR ou identificadores do provedor. A adesão pelo cliente permanece pendente das provas abaixo.

| Prova no sandbox | Evidência de aceite | Situação |
| --- | --- | --- |
| Pagamento inicial do próximo ciclo | A entrada permanece quitada. O QR registra o valor exato da parcela escolhida em centavos, com datas de vigência que cobrem apenas os ciclos seguintes aplicáveis. | Pendente |
| Conciliação do QR composto | O Asaas fornece um vínculo verificável e inequívoco entre a autorização, a primeira cobrança e o recebimento. Registre quais campos permitem conferir ambiente, pagador, valor e destino antes de baixar apenas a parcela escolhida. | Pendente |
| Exclusividade de cobrança | Enquanto a autorização estiver em criação, incerta ou com QR utilizável, Pix avulso, boleto, baixa, quitação, lote, acordo e cancelamento respeitam a reserva da parcela. A troca de método só é liberada após confirmação do encerramento aplicável no Asaas. | Pendente |
| Timeout, repetição e cancelamento | Repetir a ação mantém uma única autorização por venda. Uma resposta ambígua preserva a reserva e encaminha a conciliação. Reentregar o webhook mantém a mesma baixa, mesmo com eventos fora de ordem. | Pendente |
| Consentimento e estados do banco | Só o titular da compra pode iniciar a adesão e consentir ao vínculo de parcela e período. A recusa após recebimento mantém a baixa da parcela, e novos débitos aguardam a confirmação `ACTIVE`. | Pendente |
| Instruções dos ciclos seguintes | O cron emite apenas parcelas ainda abertas e elegíveis, dentro da janela do Asaas. O primeiro pagamento, parcelas já cobradas e renegociações ficam fora. Confira o evento e o estado final do pagamento em sandbox. | Pendente |

Use a sequência de pagamento e autorização documentada pelo Asaas para interpretar os testes. A criação, o recebimento inicial e a ativação são momentos distintos. [Fluxos de webhook do Pix Automático](https://docs.asaas.com/docs/fluxos-de-webhook)
