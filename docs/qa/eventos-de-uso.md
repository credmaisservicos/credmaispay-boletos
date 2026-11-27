# Eventos do fluxo de crédito

A medição usa a unidade da transição no banco e a flag `metricas_de_uso`. No piloto, somente as unidades selecionadas geram eventos novos. O banco registra o instante, a unidade, o painel, o papel e as propriedades abaixo.

| Evento | Quando é registrado |
| --- | --- |
| `application.started` | O agente da loja cria um rascunho no banco. Abrir o formulário sem salvar fica fora da contagem. |
| `application.submitted` | O agente da loja envia o rascunho pela primeira vez. A repetição do mesmo envio não muda o estado. |
| `application.abandoned` | Um rascunho medido completa 24 horas corridas sem primeiro envio. A contagem usa o horário do limite, mesmo quando o cron roda depois. Um primeiro envio tardio pode aparecer junto com o abandono no período. |
| `analysis.queued` | Um envio ou reenvio confirmado entra na fila. Um reenvio depois de pedido de informação abre outra rodada. |
| `analysis.opened` | Um operador de crédito assume a análise. Ler a tela sem assumir não conta. |
| `analysis.decided` | O sistema grava uma decisão. `outcome` pode ser `approved`, `rejected` ou `needs_information`. A duração usa o envio mais recente da rodada. |
| `sale.completed` | A venda de crédito é criada durante a conclusão na loja. Uma devolução ou segunda via não cria outro evento. |
| `contract.link_sent` | A operação de envio inicial do link chega a `sent` com confirmação do provedor ou conciliação. A repetição da mesma operação não conta. Uma nova emissão ou outro canal confirmado conta separadamente. Cópia manual e lembretes ficam fora da medida. |
| `contract.accepted` | O contrato passa de pendente a aceito. `channel`, quando registrado, pode ser `portal_link`, `customer_session` ou `counter_verified`. A duração começa na aprovação anterior à venda. |
| `customer.pix_generated` | O app do cliente anexa um Pix novo de quitação antecipada. A sessão precisa corresponder à compra e a cobrança ao registro do Asaas e da unidade. Reutilizar um código disponível fica fora da contagem. |
| `customer.pix_paid` | O processamento do Asaas confirma e aplica o pagamento de uma quitação cuja origem foi comprovada na geração. O pagamento pode ter sido feito por outra pessoa no banco. |

`duration_minutes` guarda minutos inteiros de 0 a 43.200. A propriedade fica ausente quando falta a origem, as datas estão fora de ordem ou o intervalo ultrapassa 30 dias. O evento continua na contagem. As demais propriedades são vazias. IDs de clientes, propostas, vendas, links e documentos ficam nos registros operacionais. A base de eventos não recebe esses identificadores, valores, texto livre, nome, CPF ou IP.

Os totais contam transições no período selecionado. Reenvios de análise e envios do link por outro canal podem produzir totais superiores ao de solicitações ou vendas. A coleta não reconstrói eventos anteriores à ativação. Se não houver uma partição para o mês, a ação operacional pode concluir sem gerar o evento.

O controle temporário do abandono fica em tabela privada com referência ao rascunho, à unidade e ao prazo. Ele é removido no primeiro envio ou quando o prazo é processado. Ao retirar a unidade da medição, o sistema cancela os prazos futuros. Os prazos já completados conservam o horário original. Reativar a medição deixa o histórico como estava e só cria prazos para novos rascunhos medidos. O cron de retenção resolve até 500 prazos a cada execução.

A origem da quitação fica em um registro operacional privado com a referência da compra e da cobrança. A medição verifica a flag na emissão e na liquidação. Cobranças antigas, parcelas individuais, acordo, lote, entrada, Pix Automático e QR de boleto exibido no app ficam fora dos eventos de Pix.

A conclusão das quatro etapas do formulário ainda precisa de um marco persistido no servidor. Seguem pendentes o login do cliente, a cobertura das demais modalidades de Pix, os erros por tela e os envios de links fora da operação confirmada.
