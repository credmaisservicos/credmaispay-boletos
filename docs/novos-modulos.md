# Módulos comerciais e financeiros

## Operador

- **Custos e resultado**: despesas por competência, categoria e situação. As despesas são registros de gestão; marcar como paga não envia dinheiro. As tarifas registradas do Asaas pertencem à CredMaisPay e aparecem separadamente, sem descontar repasses.
- **Tesouraria**: o que entrou e saiu pelo crediário no mês e os compromissos internos. O saldo da conta Asaas não aparece, porque a conta também movimenta valores de fora do app (decisão do usuário em 2026-12-08). Valores projetados não são saldo garantido; a página não realiza transferências.
- **Prospecção**: possíveis lojas, responsável, etapa e próximo retorno. A conversão comercial encaminha ao cadastro normal; não ativa uma loja nem concede acesso automaticamente.

Custos/tesouraria exigem financeiro ou administrador. Prospecção exige administrador.

## Loja

- **Orçamentos e oportunidades**: condições desejadas, validade e retorno comercial. A conversão cria um rascunho de proposta para revisão, documentos e autorização; não transfere aprovação nem aceite anterior.
- **Pós-venda**: histórico de entrega, troca e devolução. Uma anotação não altera dívida, estoque ou valores pagos. Cancelamentos financeiros continuam no fluxo autorizado existente.

Quem possui a permissão de vendas pode operar esses módulos na própria loja. O perfil caixa não ganha permissão de venda por causa dos novos menus.

## Cliente

- **Minha próxima compra**: registrar intenção em loja parceira, acompanhar o contato e desistir. É um pedido comercial; não representa limite aprovado nem promessa de financiamento.
- **Propor renegociação**: simulação em centavos, vinculada a compra própria, enviada para análise no atendimento. O operador define e aprova as condições finais. A simulação não altera a dívida e não substitui o contrato.

O cliente utiliza sua sessão nativa e vê apenas seus próprios registros.

## Equipe de rua

- **Agenda e oportunidades**: contatos, retornos, etapas e encaminhamento à ficha. Evitar documentos/CPF e dados sensíveis nas notas comerciais.
- **Metas e equipe**: acompanhamento por vendedor, distribuição de oportunidades pelo coordenador e retornos atrasados. Conversões reais dependem do vínculo com ficha e venda, não de marcar uma etapa manualmente.

Vendedor acessa a própria carteira autorizada. Coordenador acessa somente sua equipe; mudanças de equipe não transferem o acesso a toda a carteira anterior.

## Operação

- Nenhum módulo novo habilita o Asaas. A conta, a chave, o webhook e a homologação continuam necessários; seguir [Guia Asaas](integrations/asaas.md).
- Datas e valores devem ser conferidos antes de salvar. Indicadores financeiros distinguem realizado e previsto.
- Não excluir dados financeiros para corrigir uma etapa comercial. Usar os fluxos de cancelamento, conciliação ou atendimento existentes e preservar o histórico.
## Acompanhamento e relatórios

- A **Agenda da loja** reúne retornos e validades de orçamentos, interesses aguardando contato e o acompanhamento de pós-venda em aberto. Retorno e validade do mesmo orçamento são compromissos diferentes. Itens sem data têm filtro próprio e não viram atraso por suposição. A agenda abre o módulo de origem; não cria um segundo estado de conclusão.
- **Meu histórico**, no app do cliente, mostra interesses, pedidos, mensagens de atendimento, decisões públicas de renegociação e atualizações públicas do pós-venda em ordem cronológica. A sessão define o CPF; notas internas e mensagens privadas ficam de fora. O histórico pagina registros antigos sem depender do limite do resumo inicial.
- **Metas e resultados** da equipe externa compara visitas, oportunidades e oportunidades com venda real às respectivas metas. Propostas criadas sem rascunhos e vendas efetivadas aparecem separadas, no mês de Brasília; são populações independentes, sem taxa artificial de conversão. Meta zero mostra “sem meta”; o excedente permanece visível. Carteira e equipe de origem continuam valendo após transferência.
- **Exportar CSV** está disponível nos módulos comerciais, custos e funil, nas compras do pós-venda e na equipe externa. O arquivo usa os filtros atuais e a mesma autorização da tela, inclui todas as páginas até 5.000 linhas e recusa resultados maiores com orientação para reduzir o filtro. O pós-venda exporta uma compra por linha, com seu último evento; não multiplica valores pelo histórico. Valores de venda não significam recebimentos. O arquivo usa UTF-8, separador `;` e proteção contra fórmulas. Não exporta notas extras nem CPF e omite contato sem compartilhamento autorizado.

- A **Fila de pendências** do operador reutiliza os lembretes, com prioridade alta/normal/baixa, prazo em Brasília, busca e páginas de 25 registros. O padrão mostra tarefas sob sua responsabilidade; os filtros também permitem consultar as criadas por você ou todas em que participa. Atribuir uma tarefa compartilha somente esse lembrete com outro operador ativo. Os lembretes antigos continuam privados. Somente o autor edita os campos e a atribuição; autor e responsável podem concluir ou reabrir. Alterações simultâneas exigem atualizar a tela antes de salvar. A prioridade organiza a lista e não antecipa notificações. Concluir uma tarefa não executa operações financeiras nem decisões de crédito.
- As pendências podem apontar para um atendimento ou protocolo de pós-venda. Os atalhos da origem preenchem tipo e código; tarefas existentes também permitem adicionar, trocar ou remover o vínculo. A compra/solicitação vem do protocolo validado no servidor. O filtro por protocolo continua mostrando somente tarefas próprias ou atribuídas a você. Concluir a tarefa não encerra o caso. Um atendimento antigo abre pelo código mesmo fora da página ou filtro atual, sem alterar a contagem da lista.

- Os alertas comerciais aparecem dentro dos painéis: validade de orçamento, retorno para hoje/atrasado e oportunidade sem contato. Eles não enviam mensagens externas. Recarregar uma tela não cria outro aviso ou tarefa.
- Na análise de renegociação, proposta recebida, saldo atual e decisão são separados. Apenas financeiro/admin registra a decisão; prosseguir significa encaminhar à formalização existente, sem criar acordo ou alterar a dívida. Pedidos retirados ou encerrados não recebem uma decisão nova.
- O pós-venda tem acompanhamento por protocolo. Cliente vê somente situação e mensagem explicitamente pública; notas internas da loja e do operador permanecem restritas. Encerrar um acompanhamento não estorna valores, cancela venda ou movimenta estoque.
- As novas listas têm busca, filtros, total de registros e navegação por páginas. O histórico de um registro antigo pode ser consultado sem depender de estar entre os primeiros resultados.
- O funil separa atividade por data de cada etapa da evolução dos interesses criados no período. Uma etapa não se divide pela quantidade de outra população. Cada interesse é contado uma vez por etapa vinculada; várias aprovações/orçamentos não multiplicam vendas ou dinheiro.
- O valor de vendas representa vendas efetivadas, excluindo canceladas; não significa recebimento nem saldo disponível. A visibilidade por loja, vendedor e papel continua obrigatória.

## Fluxos concluídos dos painéis

- A agenda permite registrar resultado e reagendar retornos, validade de orçamento, interesses e pós-venda. O autor é o responsável identificado pelo contato, sem transferir a carteira. A data muda no registro de origem; no pós-venda é acrescentado um evento nativo. O histórico é paginado, preserva datas anteriores e recusa edição concorrente. Reenviar a mesma requisição não duplica o contato. A agenda continua incluindo interesses contatados até o encerramento ou orçamento.
- O histórico do cliente destaca eventos não lidos e filtra antes da paginação. Marcar um evento não marca mensagens futuras. A última resposta pública compartilha leitura com o centro de avisos. Eventos anteriores à ativação aparecem não lidos até serem organizados pelo cliente. Cada item indica onde acompanhar a próxima etapa, sem prometer resposta ou aprovação.
- Metas e resultados compara o mês escolhido ao anterior, por pessoa autorizada nos dois períodos. Ausência de base não gera percentual infinito. O mês atual é parcial; a carteira autorizada hoje define a consulta histórica. Retornos vencidos e oportunidades abertas há mais de 14 dias sem contato registrado nos últimos 14 dias mostram a posição de hoje.
- O operador vê alertas internos das tarefas em que participa: vencidas, vencidas há mais de 24 horas e prazos restantes de hoje. Os atalhos mantêm a privacidade da fila. Não há escalonamento, reatribuição ou envio externo automático. A fila de análise usa busca, contagens e paginação no banco, em páginas de 40, sem o limite anterior de 3.000 propostas.
- O extrato de comissões da rua mostra venda, beneficiário, base, taxa aplicada, valor e situação original. O mês é o de geração, em Brasília; totais seguem os filtros e todas as páginas. Pagamento registrado internamente não prova transferência bancária. Vendedor consulta suas comissões; coordenador, a equipe permitida pela regra nativa vigente. A tela é somente leitura.
- Asaas permanece preparado e desativado enquanto faltarem conta aprovada, chave e homologação. Boletos, Pix, baixa e repasses reais não foram homologados por estas melhorias.
