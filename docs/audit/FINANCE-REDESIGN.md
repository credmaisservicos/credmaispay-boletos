# Reformulação do financeiro CredMaisPay

## Organização da operação

A primeira leitura mostra o que precisa de ação, a situação do dinheiro e o escopo do valor. Os atalhos abrem a ferramenta correspondente com as autorizações atuais. Os detalhes de cálculo, histórico, exportação e instruções ficam junto dos registros que usam essas informações.

| Área | Visão e ferramentas |
|---|---|
| Operador | A Visão financeira reúne ocorrências em aberto, antecipações aguardando aprovação e envios com falha. As ferramentas ficam agrupadas em Conferir e transferir, Cobrar e acompanhar parcelas e Fechar e acompanhar resultados. Conciliação, Antecipações, Tesouraria, Cobrança, Mensalidades, Fechamento e Custos continuam em suas rotas. O atalho móvel dos operadores financeiros mostra a nova visão. |
| Loja | A Visão financeira usa a unidade corrente, separa aprovação, envio e revisão e identifica o valor bruto registrado no dia. Recebimentos diferencia previsão, valor liberado, revisão e crédito confirmado. Caixa separa movimento, ajustes e exportação. Mensalidade mantém acesso limitado e ação de pagamento quando permitida. Relatórios e Clientes em atraso pertencem ao acompanhamento da carteira. |
| Cliente | Início, Pagamentos e Compras dão prioridade ao próximo vencimento, contrato ou verificação. Acordos, pagamentos em conferência, recibos e comprovantes mantêm contexto próprio. Finanças apresenta evolução e planejamento com denominadores identificáveis. |
| Rua | O extrato por mês e pessoa distingue comissão a pagar, registrada como paga e cancelada. O registro interno vem identificado junto ao valor. |
| Unidades | O resumo compara vendas, propostas e antecipações no recorte escolhido. A ação de abrir uma unidade fica no cartão daquela unidade. O seletor mostra a unidade ativa da aba. |
| Links de cliente | Carnê, pagamento, aceite, documentos, identidade e simulador têm estados de atualização, indisponibilidade ou validade. Os links de cobrança distinguem compra original e acordo. A primeira ação aponta à obrigação que oferece forma de pagamento. |

Os novos resumos consultam as mesmas operações autorizadas que alimentam as áreas de origem. Conciliação usa exceções abertas. Antecipações e recebimentos usam estados da transferência. O movimento do dia usa o valor bruto de vendas no crediário, identificado como parcial. Os totais de acompanhamento não são saldo disponível para transação.

## Referências de interface

- O sistema de painéis CredMaisPay define a identidade visual, incluindo Manrope, superfícies neutras, tokens nos temas claro e escuro e realce de ação proporcional à urgência. Os componentes financeiros compõem cabeçalho, resumo e ferramentas sem criar uma segunda navegação. [Sistema de design](../design/sistema-paineis.md)
- A documentação do Stripe orienta a leitura de repasse por transação e distingue as datas de disponibilidade, envio e chegada ao banco. A aplicação mantém o Asaas como único provedor e usa essa distinção na redação das telas. [Relatório de conciliação do Stripe](https://docs.stripe.com/reports/payout-reconciliation)
- Os filtros de Linear preservam o recorte na URL ao abrir um conjunto de registros. No CredMaisPay, os atalhos levam ao filtro correspondente quando ele existe e preservam as fronteiras de perfil e unidade. [Filtros no Linear](https://linear.app/docs/filters)
- A área de pagamentos do Apple Card dá acesso rápido ao saldo e deixa o detalhamento em um segundo nível. A versão para cliente prioriza obrigação, vencimento e caminho para agir, mantendo valores e informações de cada compra. [Resumo e pagamentos no Apple Card](https://support.apple.com/guide/apple-card-web-servicing/view-balance-and-scheduled-payments-dev2c080b28f/web)

## Proteções e homologação

- Autorizações de página e ações continuam definidas no servidor. Dados da Loja usam a unidade selecionada na requisição. Mudanças de classificação contábil, cobrança e autorização seguem as regras vigentes.
- A interface diferencia previsto, pendente, em revisão, confirmado e indisponível. Atrasos, acordo vigente, parcelas originais e recebimento parcial permanecem identificados. Ações de efeito financeiro seguem os controles já exigidos pelas rotas.
- A validação de experiência precisa considerar pelo menos um papel autorizado e um de leitura, unidade única e múltiplas unidades, devolução de foco, navegação por teclado, larguras de celular e desktop, ausência de registros, falha temporária, atualização após pagamento e retornos com filtros. O aceite ponta a ponta de cobranças e repasses usa somente conta sandbox com dados sintéticos.

## Pendência de publicação

A correção do link público está no worktree. A migration precisa passar pelo teste de integração com banco descartável e ser aplicada para que a resposta pública oculte boleto e linha digitável durante toda a pausa. A tela também oculta as ações quando a resposta ainda não confirma o estado. [Migration proposta](../../supabase/migrations/202611250269_public_payment_link_proof_pause.sql) · [Teste SQL](../../tests/db/public-payment-link-proof-pause.sql)

A emissão de quitação e nada consta passou a usar o saldo contratual integral. Esse saldo inclui a entrada a cargo do cliente e os pagamentos do acordo. A obrigação de repasse da loja permanece separada. [Critério de emissão](../../src/app/api/cliente/documento/route.ts#L52)


## Evidências de validação

- A suíte integrada executou 941 testes no QA isolado da VPS. Passaram 939 na primeira rodada. A validação encontrou duas diferenças após o redesign, no texto sobre atualização de cobrança e na cobertura do novo endereço pelo guia da Loja. As duas foram corrigidas e a rodada de 43 testes focados passou, incluindo saldo de quitação, visões financeiras, recebimentos, guia e meios de pagamento. Depois do ajuste de lint no carnê, os sete testes focados nos links públicos passaram.
- A geração de tipos do Next.js e a checagem de 44 arquivos TypeScript do recorte financeiro passaram. O lint do conjunto alterado encontrou duas ocorrências, corrigidas e revalidadas no recorte final. A checagem de sintaxe e `git diff --check` também passaram.
- No Edge, as visões financeiras de Operador a 1280 e 390 px e de Loja a 390 px foram verificadas com dados fictícios. As três amostras mantiveram a largura da página igual ao viewport. Na Loja, o ajuste móvel manteve os centavos na mesma linha.
- O conjunto de migrations coincidiu byte a byte com a base QA. As verificações de runtime aconteceram na VPS isolada e o navegador de teste foi fechado. A homologação de pagamentos e repasses com confirmação ponta a ponta do Asaas e a verificação visual de todos os estados e perfis permanecem pendentes.

## Continuidade da auditoria

O recorte geral desta implementação também reorganizou crédito, balcão, atendimento, segurança, ambiente demonstrativo e páginas de acesso. Restam casos de retorno após mutação em Mural, Suporte e Orçamentos, foco após erros genéricos e relatórios auxiliares fora do recorte financeiro. A matriz original permanece como referência por tela. [Auditoria tela por tela](SCREEN-BY-SCREEN.md)


## Históricos e painéis financeiros

| Painel | Acesso principal | Dados e ações |
| --- | --- | --- |
| Operador | Financeiro de hoje e Movimentações | Seis recortes por mês, referência e página. Emissões e baixas abrem a solicitação vinculada quando disponível. Recebimentos Asaas mostram bruto, tarifa e líquido. Transferências concluídas, tarifas e eventos de estorno ou contestação têm datas próprias. |
| Operador | Cobrança de hoje, Conciliação e Fechamento | A cobrança do dia distingue a carteira de origem dos pagamentos registrados. A Conciliação permite filtrar e recuperar conferências, inclusive a última do operador. Fechamento e Tesouraria abrem o recorte do mesmo mês e da mesma origem sempre que o indicador tem histórico correspondente. A auditoria financeira conserva o mesmo filtro na consulta e no CSV. |
| Loja | Financeiro, Caixa e Repasses | O resumo diário abre a lista da unidade ativa. O histórico segue a criação, os estados e as tentativas do repasse. A visão de créditos usa a data de conclusão. O OFX depende das datas dos créditos e de um recorte completo. |
| Cliente | Meus pagamentos | Mostra o próximo vencimento e a última confirmação com acesso ao comprovante quando disponível. Permite filtrar o histórico por compra e mês. Pedidos de conferência ficam separados dos pagamentos confirmados. |
| Rua | Comissões | Exibe venda, base de cálculo, percentual, valor, situação e datas registradas no histórico. |
| Unidades | Financeiro das unidades | Compara somente unidades autorizadas e mostra os totais consolidados quando o recorte está completo. O atalho da unidade selecionada leva à tela correspondente da Loja. |

O intervalo usa horário de Brasília. Uma emissão usa a data de registro, uma baixa usa a data do pagamento e uma transferência concluída usa a data da conclusão. A tarifa de transferência usa a data do registro da tarifa. Eventos do Asaas que indicam revisão aparecem com data e referência. A conferência registra a decisão e suas evidências quando disponíveis.

A tela Movimentações do Operador exige permissão financeira no servidor. O histórico de repasses mostra as datas e os estados registrados, incluindo falhas e cancelamentos. O escopo da Loja segue a unidade ativa autenticada. Nenhuma migration foi aplicada. A entrada em produção depende da pendência do link público descrita acima.

### Validação dos históricos e painéis

- Os 152 testes do recorte financeiro fora do arquivo de repasses e os 11 testes de repasses passaram na VPS isolada. Houve um ajuste na simulação do calendário da Loja para representar a contagem da consulta, inclusive quando ela retorna zero.
- A geração de tipos do Next.js e a checagem TypeScript passaram. O lint dos 27 arquivos de código do recorte e o `git diff --check` passaram.
- A prévia HTTP com dados fictícios confirmou oito telas. Verificou Financeiro de hoje, Movimentações e Conciliação no Operador, Caixa e Recebimentos na Loja, Pagamentos no Cliente, Comissões no Rua e Resumo das unidades. A fonte externa foi simulada para manter a prévia sem rede. Os testes confirmam a renderização e os rótulos da tela. A conferência visual e a integração ponta a ponta com o Asaas seguem pendentes.


## Conferência de vendas, margem, caixa e recuperação

| Ferramenta | Acesso | Regra |
| --- | --- | --- |
| Conferência de vendas | Loja → Financeiro → Conferir minhas vendas. Abra a venda e selecione Conferir repasse. | Exibe o valor bruto, a comissão gravada e o repasse da unidade ativa. Destaca qualquer diferença com o líquido esperado. A referência da Loja é o identificador interno do repasse. O Operador com permissão financeira pode pesquisar a conciliação pelo identificador da transferência. |
| Margem e comparação | Loja → Simular parcelas → Comparar margem e recebimento. | Usa o valor da venda e a comissão aplicável ao crediário. Custo, tarifa, taxa e prazo de Pix e cartão são informados pela loja para cada simulação. Os dados entram só no cálculo em tela. |
| Planejamento de caixa | Loja → Recebimentos. | Usa a posição da unidade ativa. A data de aprovação serve à estimativa de até 24 horas. Em aprovação ainda não tem data prevista de crédito. Transferência concluída usa o registro de conclusão. |
| Carteira e recuperação | Operador → Cobrança → Carteira e recuperação. | Vencidas, acordos ativos e perdas ficam acessíveis na carteira. No mês escolhido, a baixa como perda usa a data da marcação, e a recuperação usa a data de pagamento. O saldo das perdas em aberto usa a posição atual. |
| Desempenho e metas | Loja → Financeiro → Desempenho da loja ou Acompanhar metas de vendas. | Usa relatórios e metas existentes. A manutenção de metas fica restrita ao responsável. |

A operação garantida atribui à CredMaisPay o risco da inadimplência do consumidor. A posição de cobrança é informativa para a loja. Qualquer obrigação da loja depende das condições contratuais e do evento que a originou.

O ledger de partidas dobradas continua como etapa de arquitetura. Antes da adoção, é necessário mapear lançamentos de venda, recebimento, repasse e estorno, definir a data de corte e conferir os saldos com o provedor em paralelo. Esta etapa reaproveitou os registros, permissões e consultas existentes.

### Desenho inicial do ledger

| Evento de origem | O que registrar | Conferência |
| --- | --- | --- |
| Venda elegível | Valor do contrato, comissão aplicada e obrigação de repasse à loja em contas distintas, vinculados à venda. | Comparar com o contrato aceito e a entrada confirmada, quando houver. |
| Recebimento confirmado | Baixa pelo valor confirmado e movimentação no provedor. A tarifa tem lançamento próprio. | Conciliar valor bruto, tarifa e líquido com o registro do Asaas. |
| Repasse concluído | Baixa da obrigação da loja e saída do provedor. Repasses agrupados preservam o vínculo de cada venda. | Somar os repasses do grupo e comparar com a transferência confirmada. |
| Estorno ou correção | Lançamento compensatório vinculado ao original e ao histórico de conferência. | Preservar o original e validar o efeito líquido antes e depois da correção. |

O desenho usa centavos inteiros, débitos e créditos com soma igual por evento e chave idempotente por origem e efeito financeiro. O saldo oficial é calculado pelos lançamentos registrados. Adoção condicionada à revisão do plano de contas, definição da data de corte e comparação paralela com o extrato, os recebimentos e as obrigações atuais. Os alertas de divergência podem partir da conciliação existente. Uma futura análise por IA deve citar o período e as fontes e operar em modo de leitura.

### Validação da conferência, do caixa e da recuperação

- Os 182 testes do recorte passaram na VPS isolada. A cobertura inclui cálculo em centavos, presença de taxas explícitas, previsão na virada de mês, ajuste da contagem do calendário, acesso por perfil e filtros do histórico de recuperação.
- A geração de tipos do Next.js, a checagem TypeScript do recorte, o lint de 16 arquivos e a análise de sintaxe passaram. O `git diff --check` passou.
- A compilação da prévia HTTP excedeu o prazo no QA. A conferência visual e a homologação com o Asaas seguem pendentes.

## Link público em conferência e alertas financeiros

- O mesmo link público válido preserva parcelas, vencimentos, valores e total em aberto durante a pausa. A resposta do banco suprime boleto e linha digitável para parcelas e acordos. A tela só habilita pagamento quando recebe o estado liberado.
- A cotação de Pix em lote usa o predicado de pausa comum. A aplicação consulta a reserva antes de devolver o código. A conclusão do Pix individual verifica o estado sob a trava da venda, inclusive para parcelas de acordo. Um código já entregue depende do cancelamento no provedor.
- A Central de alertas fica em Operador → Conciliação. Exibe transferências atrasadas, pagamentos sem vínculo, divergências, estornos e contestações. Cada alerta mostra tempo, valor quando conhecido, equipe indicada e atalho para a referência da ocorrência. O CSV preserva o recorte e informa quando ele ultrapassa mil registros.
- Os 131 testes do recorte, a geração de tipos do Next.js, o TypeScript e o lint passaram na VPS isolada. A regressão cobre bloqueio na página, retomada após a pausa, resposta sem estado, reuso de lote e seleção dos alertas. O parser PostgreSQL analisou os três comandos da migration e a sintaxe do teste SQL. A migration e o teste SQL ainda precisam ser executados no banco de QA descartável.
- A homologação com o Asaas depende de um app e de um banco de QA descartáveis, credenciais sandbox, webhook e destino de teste. O runner existente precisa simular o aceite antes de emitir cobranças de vendas novas. A evidência deve registrar emissão, recebimento, replay sem segunda baixa e um repasse concluído no provedor e no app. [Runner sandbox](../../tests/e2e/sandbox-asaas.mjs) · [Guia Asaas](../integrations/asaas.md)

## Fechamento mensal por referência

O Fechamento reúne recebimentos, transferências e tarifas de transferência em **Conferência do mês**. A tabela preserva o período e abre os lançamentos pelo identificador. O demonstrativo e o CSV do contador continuam no formato existente. **Baixar conferência do mês** gera um segundo CSV com as mesmas referências, valores dos dois lados quando disponíveis, diferença absoluta, direção da diferença, situação e links. Os pares comparáveis somam somente registros com valores nos dois lados.

| Origem | Período e evidência |
| --- | --- |
| Recebimentos | Recibos Asaas de produção pela data de registro. Valor bruto comparado ao evento interno de baixa da mesma referência, inclusive de outro mês. Baixas Asaas com recibo em outro mês ficam com o recibo. Baixas sem recibo comprovado aparecem no mês do processamento, com valor Asaas em branco. |
| Repasses | Repasses concluídos no sistema pela data de conclusão. Itens agrupados usam a referência de transferência do lote. A diferença exige uma confirmação `DONE` gravada em uma operação Asaas de produção. Registros legados ou sem essa evidência ficam sem par comprovado. |
| Tarifas | Taxa de transferência registrada no mês comparada ao valor do Asaas gravado no retorno da operação. Tarifas de recebimento vêm somente do recibo e aparecem em total próprio. |

A conferência usa registros persistidos. Diferencia ausência de contrapartida, valores iguais e divergências. O demonstrativo preserva o resultado bruto e informa que o mês atual ainda está em andamento. Quando a leitura falha ou o recorte ultrapassa o limite, a tabela e o CSV de conferência ficam indisponíveis, e os históricos continuam como alternativa de consulta.

A visão exige permissão financeira antes de consultar as fontes. A exportação respeita a mesma autorização. O comparativo cobre a evidência disponível no sistema. A confirmação bancária externa, o teste SQL da migration do link público e a homologação no Asaas sandbox permanecem pendentes.


Na VPS isolada, os 91 testes do recorte, a geração de tipos do Next.js, o TypeScript e o lint passaram. Eles verificam a renderização com dados fictícios, a permissão financeira, a correspondência exata por referência, o tratamento de meses distintos, os repasses agrupados e a exportação.
