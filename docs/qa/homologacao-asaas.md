# Homologação financeira com o Asaas

## Estado atual

As provas locais usam Postgres descartável e respostas do provedor simuladas. Cobrem substituição de boleto por Pix, cobrança e transferência com timeout, reemissão da entrada, acordo, atualização por webhook e idempotência. A validação com uma conta do Asaas segue pendente. Registre o resultado de cada etapa abaixo assim que houver uma execução no provedor. [STATUS da entrega](../prompts-entrega/STATUS.md)

## Preparar a execução

1. Use o mesmo commit do release em homologação, com Supabase isolado, fixtures sintéticas, Asaas sandbox e credenciais próprias. Confira o destino do webhook, `/api/ready` e o ambiente efetivo na tela do Asaas antes de emitir a primeira cobrança. [Ambiente de homologação](../release/homologacao.md) · [Configuração da integração](../integrations/asaas.md)
2. Crie uma venda por cenário, com protocolo rastreável, contrato aceito e entrada quando o cenário precisar dela. Use um perfil financeiro para operação e um perfil de loja para conferência. Configure destino de teste para antecipação.
3. Depois de concluir o sandbox, use uma operação controlada com valores e destinatários aprovados para as etapas permitidas em produção. Use o procedimento de backup e rollback do release e interrompa a rodada diante de qualquer baixa, cobrança ou transferência em duplicidade.

## Etapas e critérios de aceite

| Etapa | Execução e evidência esperada | Sandbox | Produção controlada |
| --- | --- | --- | --- |
| Boleto | Emitir, abrir PDF, conferir vencimento, valor e linha digitável no app e no Asaas. | Pendente | Pendente |
| Pix | Gerar entrada e parcela, comparar o valor, receber pelo fluxo de teste do Asaas e verificar a identificação da cobrança. | Pendente | Pendente |
| Reemissão | Usar entrada com QR vencido e gerar outro. Confirmar cancelamento da cobrança anterior e uma única substituição em tentativas repetidas. | Pendente | Pendente |
| Webhook e baixa | Conferir confirmação, recebimento, baixa e tarifa. Uma reentrega do mesmo evento mantém o saldo e a baixa. | Pendente | Pendente |
| Cancelamento | Cancelar venda com cobranças abertas, conferir as cobranças no Asaas e o estado da venda e parcelas no app. | Pendente | Pendente |
| Acordo | Criar acordo com boleto antigo, conferir o cancelamento antes de gerar cobrança do acordo e receber uma parcela do acordo. | Pendente | Pendente |
| Quitação e Pix em lote | Para vendas separadas, substituir cobranças rastreadas, conferir o total e pagar. Conferir a baixa de cada parcela incluída. | Pendente | Pendente |
| Antecipação | Iniciar envio, conferir valor e destino, acompanhar até `DONE` e conferir a entrada no destino de teste e o extrato da loja. | Pendente | Pendente |
| Estorno | Usar cenário permitido pelo provedor e conferir o registro do evento, a conciliação e o histórico da baixa original. | Pendente | Pendente |
| Contestação | Usar cenário habilitado ou evento de teste fornecido pelo Asaas. Conferir o item de revisão e a associação com a cobrança. | Pendente | Pendente |
| Aviso divergente | Reconsultar um recebimento que chegou antes da confirmação da API. Conferir reprocessamento posterior, resultado e auditoria. | Pendente | Pendente |

Para cada linha, registre data e hora de Brasília, ambiente, commit, protocolo fictício, referências mascaradas do provedor, estado inicial, estado final, identificador do registro de auditoria e responsável. Guarde evidências com chaves, links privados, identificadores completos de pagamento e dados pessoais ocultos. Quando uma etapa depender de habilitação do Asaas, registre a capacidade pendente e a referência do chamado.
