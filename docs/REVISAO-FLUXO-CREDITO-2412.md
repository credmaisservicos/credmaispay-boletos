# Da ficha à cobrança

Revisão de 24/12/2026 na branch `melhoria/fluxo-credito-2412`, a partir de `591620ec`. A versão publicada continua separada.

## O que conferir em uma demonstração

| Quem | Cenário | Resultado esperado |
| --- | --- | --- |
| Cliente | Preenche o link da loja e manda os três extratos fora de ordem | Cada arquivo mantém o mês indicado na tela. Substituir um documento não conta como um mês adicional. |
| Loja | Abre uma ficha sem preço, completa a venda e tenta reenviar | A ficha espera a loja definir o valor. A solicitação mantém o vínculo com a unidade e o comprador e não é criada em duplicidade. |
| Loja do segmento de pneus | Informa uma empresa compradora | A análise recebe a empresa, o CNPJ e os anexos correspondentes à compra empresarial. |
| Analista | Recebe condições estimadas de uma ficha online | O caso exige decisão humana mesmo que a aprovação automática esteja ativa. Propostas com condições preenchidas pela loja seguem a política existente. |
| Analista | Pesquisa, muda de página e abre uma ficha | O retorno preserva a busca e a página. Uma pesquisa sem resultados mantém os filtros. A fila identifica o responsável e a espera pela loja. |
| Loja | Acompanha a venda já confirmada | A tentativa de envio, a validade do link e a assinatura aparecem como fatos distintos. A loja pode reenviar o link. |
| Cliente | Envia a selfie pelo aplicativo e aguarda a revisão | O aplicativo volta a consultar o resultado. Após a pausa, o cliente pode retomar ou pedir atendimento. A liberação da assinatura depende da resposta do servidor. |
| Financeiro | Abre a projeção de 7 ou 30 dias e escolhe uma data | O primeiro dia é hoje. O total vem dos mesmos valores diários do gráfico. A consulta de uma data usa o vencimento útil. |
| Financeiro | Filtra uma loja, busca, ordena e exporta | O relatório de lojas acompanha a seleção e a ordenação sem se limitar à página atual. Em Recebimentos, um filtro inválido ou uma leitura incompleta interrompem a exportação. |

## Como comparar os valores

- Recebimentos soma parcelas e acordos. Usa o valor pago quando disponível e a data de pagamento no fuso de São Paulo. Se o valor pago não estiver registrado, usa o valor da parcela. As parcelas originais substituídas por um acordo ficam fora da soma.
- O painel por loja inclui também as entradas pagas das vendas. Compare o total de parcelas e acordos mais essas entradas com a coluna de recebidos. O saldo considera os repasses.
- A data do contrato é preservada. Para classificar o atraso e disparar lembretes, o sistema considera o vencimento útil. Um novo pedido de envio também confere o atraso antes de liberar uma cobrança agendada.
- A previsão não garante que a parcela será paga. Uma falha na leitura do calendário ou das antecipações aparece como indisponibilidade.

## Banco e limites da revisão

As migrações seguem a ordem 0561 (conversão e documentos), 0562 (recebimentos e dia útil), 0563 (calendário) e 0564 (análise das condições estimadas). A interface financeira usa a função criada pela 0563. As migrações foram testadas em PostgreSQL descartável. Nenhum registro anterior foi reprocessado.

O mês do extrato é identificado pela posição escolhida no envio. O analista ainda precisa conferir o conteúdo do arquivo. A tentativa de envio não comprova a entrega ao destinatário. A verificação facial continua configurável segundo as regras vigentes. Os testes automáticos não medem a precisão biométrica.

A revisão não altera juros, multas, condições comerciais ou credenciais. A homologação com câmera em dispositivo real, mensageria e provedor de pagamentos continua separada dos testes com dados fictícios.
