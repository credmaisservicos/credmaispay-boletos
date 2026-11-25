# Revisão dos fluxos do CredMaisPay

A lista de Lojas é a referência para as telas de operação. A primeira leitura apresenta o registro ou a tarefa. Uma ação principal tem destaque. Busca e seletores ficam junto dos resultados. Opções menos frequentes abrem sob demanda. A ficha reúne a situação, o responsável pelo próximo passo e o histórico.

## Decisões por fluxo

| Área | Organização da tela | Automação e próximo passo |
| --- | --- | --- |
| Operador · Caixa, pendências e fila | Lista de trabalho à frente. Ordenação em seletor. Indicadores e rotinas em seções próprias. | A busca reaproveita os filtros ativos. Nos itens com espera ou prazo, destacar a próxima ação já permitida ao perfil. |
| Operador · Solicitações e crédito | Lista antes dos gráficos. Prévia com valor, situação e operador responsável. Na ficha, documentos ao lado da decisão. | Reusar a fila para abrir o próximo caso e colocar a pendência correta à frente. Pedido de documento, decisão e exceções passam pelo operador. |
| Operador · Lojas e cadastros | Matriz e filiais no mesmo grupo. Ficha da filial no contexto da rede. | Colocar a matriz no convite de filial e conservar filtros ao voltar à lista. |
| Operador · Clientes, contatos inválidos e duplicados | Busca, segmento e lista no mesmo bloco. Prévia ao escolher um cadastro. | Levar ao cadastro que precisa de correção e reusar os indicadores existentes. Revisão humana para vincular duplicados. |
| Operador · Cobrança, cancelamentos e contratos | Primeira visão por tarefa pendente e vencimento. Exportação, histórico e indicadores disponíveis em suas seções. | Exibir o estado real da régua e do envio. Ações de lote mostram destinatários e efeitos antes de confirmar. |
| Operador · Financeiro e relatórios | Antecipações, conciliação e fechamento com valor, situação e exceções visíveis. Detalhes e exportação no contexto do período. | Aproveitar baixas e evidência do Asaas. Destacar divergências, falhas e contas faltantes para revisão. |
| Operador · Atendimento, comunicação e captação | Fila, conversa e ações contextuais. Em captação, priorizar retorno vencido e retorno de hoje. | Preencher contexto a partir do contato ou protocolo existente. Mensagem pronta pode ser conferida antes do envio. |
| Operador · Configurações, auditoria e saúde | Busca pela tarefa ou ajuste, formulário por seção e histórico no destino pertinente. | Exibir falha, última execução e recuperação disponível para rotinas. Acesso conforme o perfil. |
| Loja · Início, solicitações e venda | Destacar nova solicitação e o que a pessoa precisa resolver. Na ficha, contrato, entrada e entrega em ordem de andamento. | Retomar a etapa certa e manter o contexto da unidade e da lista. Reusar dados já informados e a emissão de carnê após aceite. |
| Loja · Clientes e consultas | Busca frequente visível. Grupo, etiqueta e bairro em seletores. Contato e próximas ações na ficha. | Preservar busca ativa e filtros. Reusar dados autorizados nas consultas com confirmação de finalidade. |
| Loja · Recebimentos e operação | Mostrar o que vence, o que foi recebido e o que precisa de correção. Relatórios, material, equipe e ajustes nos destinos próprios. | Indicar bloqueios de repasse, atualização pendente e lembretes existentes no registro certo. |
| Loja · Fichas, orçamento e pós-venda | Cada lista abre na etapa em que o lojista trabalha. Estoque, entrega, orçamento e retorno comercial identificados pelo estado. | Associar ficha, orçamento, pedido e histórico quando já houver vínculo. Sugerir retorno com base no prazo existente. |
| Cliente · Início, pagamentos e compras | Próximo pagamento ou aceite em destaque. Uma entrada para renegociar. Contrato, recibo e entrega na compra. | Abrir a compra na renegociação quando o recorte em atraso identifica uma única compra. Mostrar comprovante em análise até a confirmação. |
| Cliente · Conta, atendimento e portais por link | Dados, avisos e segurança em Conta. Ajuda no contexto do pagamento ou da compra. Pagamento por link direto à ação disponível. | Preencher assunto e compra quando vierem da tarefa. Conservar as proteções de sessão e validade do link. |
| Rua · Agenda, contatos, metas e comissões | Contatos com ação de cadastro no topo. Agenda focada no retorno. Metas e comissões com períodos e registros próprios. | Pré-preencher o que já consta no contato e vincular a ficha enviada ao histórico. Autorizações são conferidas no ponto de envio. |
| Acesso, cadastro e recuperação | Um passo por vez, com rótulos curtos, erro junto ao campo e indicação de retomada. | Reusar convite, unidade e protocolo quando estiverem válidos. Preservar confirmação de identidade e de consentimento. |

## Primeira entrega

- Caixa do operador: busca, loja e ordem em um formulário. Pesquisar preserva área, loja, cliente na loja, adiados e ordenação.
- Clientes do operador: segmento em seletor e prévia exibida ao escolher o cadastro.
- Solicitações do operador: lista primeiro, indicadores abaixo e visões salvas sob demanda.
- Clientes da loja: grupo e etiqueta em seletores.
- Pagamentos do cliente: uma entrada para renegociar, com a compra selecionada quando há uma única compra no recorte em atraso.
- Contatos da rua: título igual ao item de navegação e cadastro acessível no cabeçalho.

## Segunda entrega

- Cobrança de hoje: fila e filtros por cliente, loja e motivo antes do resumo. A ação de contato usa o canal disponível. O lote exige revisar canais e alcance e volta aos filtros da lista.
- Antecipações: fila de aprovação e falhas primeiro. Reenvio em lote pede revisão do extrato. O histórico reúne filtros e exportação, e os indicadores mensais ficam em uma seção expansível.
- Conciliação: tipo de exceção por seletor, exceção prioritária em destaque, grupos sem itens recolhidos e histórico acessível por um botão próprio.

## Terceira entrega

- Crédito e venda. A fila de análise e as solicitações da loja usam seletores e deixam a ação principal junto da ficha. A atribuição em lote aparece após selecionar fichas. A loja retoma pelo aceite ou pela entrada quando essa é a etapa registrada da venda.
- Pendências e qualidade de cadastro. Busca e filtros abrem a tela de Pendências. Cancelamentos e Contratos mostram primeiro os casos mais antigos. Contatos inválidos tem busca por cliente ou loja e filtro pelo problema. Vincular cadastros parecidos pede confirmação.
- Atendimento, captação e relatórios. A conversa vem antes dos indicadores. A carteira de prospecção vem antes do formulário. Relatórios usa o período selecionado na comparação e no CSV. Fechamento prioriza as movimentações do período.
- Operação da loja. Fichas online combina busca e situação. Orçamentos abre na lista. Pós-venda mostra os grupos com vendas. Recebimentos agrupa filtros e permanece no extrato depois de aplicar um recorte.
- Portal do cliente e Rua. O início do cliente reúne as ações rápidas e abre o envio de comprovante com assunto preenchido. Compras vem antes da central de documentos. Conta recolhe as preferências e Atendimento recolhe os canais alternativos. Agenda mostra retornos antes do calendário.
- Administração e acesso. Configurações abre na busca por ajuste. Auditoria prioriza filtros e eventos e usa o mesmo recorte no CSV. Saúde exibe filas com itens e ordena rotinas com problemas primeiro. O formulário de entrada tem controle para visualizar a senha digitada.

## Quarta entrega

- Rua. O início abre nos retornos agendados, com link para cada contato na Agenda. Metas apresenta o resultado por vendedor antes da comparação. Comissões alinha mês e situação com os totais e os lançamentos.
- Loja. O início concentra as pendências junto ao balcão, com um único seletor de tipo. A Agenda mantém o recorte ao navegar e reúne canais de contato, histórico e registro de origem no menu do compromisso.
- Operador. O Painel gerencial mostra filas e próximas análises antes dos resultados. Lembretes apresenta os vencidos antes dos próximos, com calendário, ações secundárias e campos opcionais sob demanda.

## Quinta entrega

- Vendas e entregas. Busca e registros aparecem antes dos indicadores. Vendas abre a prévia na venda selecionada e volta aos mesmos filtros. A conferência de entrega mantém filtro e página, inclusive quando o registro mudou durante a revisão.
- Parcelas e vencidas. Busca, loja e situação ou faixa ficam juntas. No celular, cada parcela mostra os dados principais sem rolagem lateral. Calendário, encargos e indicadores ficam disponíveis em seções expansíveis. A baixa segue com confirmação.
- Loja. Vendas pagas mantém os dados opcionais do cliente recolhidos e o histórico conserva o recorte no CSV. Clientes em atraso abre na lista de orientação, com contato apenas quando há telefone válido.

## Critérios de verificação das próximas telas

- Conferir perfis, unidade ativa, links diretos e filtros ao voltar.
- Testar a tarefa principal com teclado e toque. Conferir 390 e 1366 px, tema escuro, estado vazio, carregamento e falha.
- Medir os cliques até a ação e verificar se a pessoa entende quem age em seguida.
- Usar dados fictícios na revisão visual. Preservar permissões, isolamento de unidades, registros de auditoria, decisão humana e confirmações financeiras.

## Inventário de telas

Rotas de páginas do código. Os parâmetros entre colchetes representam detalhes de registros. A inclusão no inventário indica cobertura do levantamento. As entregas acima registram as rotas trabalhadas.

<details>
<summary>Operador (94)</summary>

- `/operador/ajuda`
- `/operador/analise`
- `/operador/atendimentos`
- `/operador/auditoria`
- `/operador/avaliacoes`
- `/operador/avisos-clientes`
- `/operador/busca`
- `/operador/cadastros-parecidos`
- `/operador/caixa`
- `/operador/cancelamentos`
- `/operador/clientes`
- `/operador/clientes/[id]/contatos`
- `/operador/clientes/[id]/editar`
- `/operador/cobranca-hoje`
- `/operador/cobrancas`
- `/operador/cobrancas/lembretes`
- `/operador/cobrancas/lote`
- `/operador/comunicados`
- `/operador/conciliacao`
- `/operador/configuracoes`
- `/operador/configuracoes/aprovacao-automatica`
- `/operador/configuracoes/atendimento`
- `/operador/configuracoes/avisos`
- `/operador/configuracoes/cobranca`
- `/operador/configuracoes/consultas`
- `/operador/configuracoes/contato`
- `/operador/configuracoes/contrato`
- `/operador/configuracoes/descontos`
- `/operador/configuracoes/documentos`
- `/operador/configuracoes/feriados`
- `/operador/configuracoes/gestao`
- `/operador/configuracoes/historico`
- `/operador/configuracoes/indicacoes`
- `/operador/configuracoes/integracoes`
- `/operador/configuracoes/ofertas`
- `/operador/configuracoes/parcelamento`
- `/operador/configuracoes/repasses`
- `/operador/configuracoes/tarifas`
- `/operador/configuracoes/taxas`
- `/operador/configuracoes/validade`
- `/operador/consultas`
- `/operador/consultas/[id]`
- `/operador/conta`
- `/operador/contatos-invalidos`
- `/operador/contratos`
- `/operador/cpf/r/[ref]`
- `/operador/custos`
- `/operador/demonstracao`
- `/operador/entregas`
- `/operador/equipe`
- `/operador/fechamento`
- `/operador/feriados`
- `/operador/fila`
- `/operador/funil-comercial`
- `/operador/indicacoes`
- `/operador/indicadores`
- `/operador/lgpd`
- `/operador/lojas`
- `/operador/lojas/[id]`
- `/operador/lojas/[id]/cadastro`
- `/operador/lojas/cadastros`
- `/operador/lojas/cadastros/[id]`
- `/operador/lojas/nova`
- `/operador/materiais`
- `/operador/mensagens`
- `/operador/mensalidades`
- `/operador/notificacoes`
- `/operador/painel`
- `/operador/pendencias`
- `/operador/pos-venda`
- `/operador/pre-aprovados`
- `/operador/prospeccao`
- `/operador/relatorios`
- `/operador/relatorios/atendimentos`
- `/operador/relatorios/montar`
- `/operador/renegociacoes/[id]`
- `/operador/repasses`
- `/operador/respostas`
- `/operador/restricoes`
- `/operador/rua`
- `/operador/safra`
- `/operador/saude`
- `/operador/saude-lojas`
- `/operador/seguranca`
- `/operador/solicitacoes`
- `/operador/solicitacoes/[id]`
- `/operador/suporte`
- `/operador/suporte/[id]`
- `/operador/tarefas`
- `/operador/tesouraria`
- `/operador/tv`
- `/operador/vencidas`
- `/operador/vendas`
- `/operador/whatsapp`

</details>

<details>
<summary>Loja (58)</summary>

- `/loja`
- `/loja/agenda`
- `/loja/ajuda`
- `/loja/avaliacoes`
- `/loja/busca`
- `/loja/caixa`
- `/loja/clientes`
- `/loja/clientes/[id]`
- `/loja/clientes/[id]/editar`
- `/loja/clientes/importar`
- `/loja/clientes/novo`
- `/loja/cobrancas`
- `/loja/comunicados`
- `/loja/consulta`
- `/loja/consultas`
- `/loja/consultas/[id]`
- `/loja/consultas/historico`
- `/loja/consultas/precos`
- `/loja/consultas/recarga`
- `/loja/conta`
- `/loja/desempenho`
- `/loja/divulgacao`
- `/loja/equipe`
- `/loja/etiquetas`
- `/loja/fichas`
- `/loja/funil-comercial`
- `/loja/historico`
- `/loja/materiais`
- `/loja/mensalidade`
- `/loja/modulos`
- `/loja/mural`
- `/loja/notificacoes`
- `/loja/novidades`
- `/loja/orcamentos`
- `/loja/perfil`
- `/loja/pos-venda`
- `/loja/produtos`
- `/loja/produtos/[id]`
- `/loja/produtos/estoque`
- `/loja/produtos/novo`
- `/loja/recebiveis`
- `/loja/recompra`
- `/loja/relatorios`
- `/loja/repasses`
- `/loja/simulador`
- `/loja/solicitacoes`
- `/loja/solicitacoes/[id]`
- `/loja/solicitacoes/[id]/resumo`
- `/loja/solicitacoes/[id]/venda`
- `/loja/solicitacoes/nova`
- `/loja/suporte`
- `/loja/suporte/[id]`
- `/loja/treinamento`
- `/loja/tutorial`
- `/loja/tutorial/[slug]`
- `/loja/tv`
- `/loja/vendas-pagas`
- `/loja/vendas-pagas/[id]`

</details>

<details>
<summary>Cliente (21)</summary>

- `/cliente`
- `/cliente/ajuda`
- `/cliente/atendimento`
- `/cliente/avisos`
- `/cliente/compras`
- `/cliente/compras/[saleId]`
- `/cliente/confirmar-contato`
- `/cliente/documentos`
- `/cliente/financas`
- `/cliente/historico`
- `/cliente/indique`
- `/cliente/inicio`
- `/cliente/link`
- `/cliente/lojas`
- `/cliente/mais`
- `/cliente/negociar`
- `/cliente/oportunidades`
- `/cliente/pagamentos`
- `/cliente/pos-venda`
- `/cliente/seguranca`
- `/cliente/simular`

</details>

<details>
<summary>Rua (7)</summary>

- `/rua`
- `/rua/agenda`
- `/rua/comissoes`
- `/rua/metas`
- `/rua/nova`
- `/rua/oportunidades`
- `/rua/oportunidades/[id]/ficha`

</details>

<details>
<summary>Acesso, portais por link e demais páginas (31)</summary>

- `/`
- `/acesso-negado`
- `/auth/confirmar`
- `/auth/erro`
- `/c/[token]`
- `/cadastro-loja`
- `/cadastro-loja/[token]`
- `/cadastro-loja/acompanhar/[token]`
- `/crediario-digital`
- `/crediario/carnes/[saleId]`
- `/definir-senha`
- `/demo`
- `/demo/carne`
- `/demo/cobrancas`
- `/entrar`
- `/entrar/verificar`
- `/enviar/[token]`
- `/excluir-conta`
- `/ficha/[slug]`
- `/identidade/[token]`
- `/inicio`
- `/instalar`
- `/lojas`
- `/pagar/[token]`
- `/privacidade`
- `/recuperar-senha`
- `/simular/[slug]`
- `/termos`
- `/unidades`
- `/unidades/nova`
- `/unidades/resumo`

</details>
