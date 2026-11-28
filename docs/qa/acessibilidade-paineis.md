# Acessibilidade dos painéis

No standalone local de `391641c6`, o Edge passou nas 33 navegações do teste com dados fictícios, em 390, 640 e 1.280 px. Todas as páginas exibiram um título na região principal, receberam foco visível no primeiro Tab e ficaram dentro da largura da janela. A árvore de acessibilidade expôs nomes para todos os controles verificados. O console permaneceu sem erros.

| Painel | Telas |
| --- | --- |
| Loja | Balcão, Fichas online, Solicitações e Produtos |
| Operador | Fila, Lojas, Vendas e Crédito pré-aprovado |
| Cliente | Início, Pagamentos e Mais |

## Como repetir

Com o standalone da revisão em loopback e o modo de prévia local habilitado, execute `node tests/e2e/panel-accessibility-smoke.mjs http://127.0.0.1:3139`. O script põe a aba em primeiro plano e espera por um título visível, depois mede largura, foco inicial, árvore de acessibilidade e console. Também lista controles pequenos e textos que precisam de conferência. A largura de 640 px aproxima o espaço disponível numa tela de 1.280 px a 200%. A prova de zoom nativo está registrada abaixo.

## Achados

- A aba Catálogo chegou a exibir texto branco sobre fundo branco durante a troca de abas. A cor de fundo agora fica no próprio item ativo. O Edge conferiu a troca em 390, 640 e 1.280 px e a cor nos temas claro, escuro e de alto contraste em `811f1395`.
- Em `391641c6`, a árvore mostrou a tabela de Fichas com 5 cabeçalhos e 15 células de dados e a de Solicitações com 6 cabeçalhos e 78 células de dados nas três larguras. Todos os rótulos da seleção em lote mediram pelo menos 44 × 44 px e Solicitações exibiu uma única caixa acessível para selecionar a página inteira.
- Na reprodução inicial de Solicitações a 1.280 px, o Edge headless marcou a aba como oculta. O HTML já continha a tabela, mas o navegador suspendeu o quadro de renderização usado pelo React para revelar o conteúdo. Trazer a aba à frente revelou a tabela na mesma navegação. O script atualizado mantém as mesmas verificações da tabela e exige também que a aba e o título estejam visíveis.
- O relatório automático apontou outros controles pequenos em 20 das 33 navegações. A análise por controle precisa considerar o espaço entre alvos e as exceções para links dentro de texto. A amostra automática de contraste teve seis textos sobre fundos fora do alcance da medição. [WCAG 2.2 · Tamanho mínimo do alvo](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
- No build limpo `dcc31a3d`, passaram as 33 navegações. A busca do cabeçalho tem pelo menos 44 px de altura e foco visível quando aparece. O teste também confirmou que o campo fica oculto nas larguras estreitas previstas. A rolagem por teclado e a impressão de tabelas passaram. Antes do build limpo, os arquivos estáticos do checkout reutilizado ainda serviam CSS anterior sem a regra de impressão.
- No build limpo `eac53460`, o roteiro `store-catalog-profile-layout.mjs` confirmou que Cadastro oficial fica para consulta e que apenas telefone, e-mail e WhatsApp são editáveis em Dados da loja. Na prova a 390 e 1.280 px, os botões do perfil e do logo se alinham conforme a largura, a busca do catálogo tem espaço próprio e o cadastro de produto mantém rótulos associados. A origem HTTPS fictícia serve apenas para montar o QR e o endereço de divulgação.

O ensaio com NVDA, o percurso completo por teclado e os demais achados pendentes permanecem no escopo F13-03. [Critérios de aceitação](../audit/ACCEPTANCE-CRITERIA.md)

## Zoom nativo a 200% em homologação

A rodada usou Chromium com perfis sintéticos autenticados de operador, loja e cliente, além de páginas públicas, no release `dfb8cfd10136`. Uma extensão temporária em perfil isolado acionou o zoom automático do navegador por aba e confirmou o fator 2. A largura útil passou de 1.264 px para 632 px. As 13 telas mantiveram título e conteúdo dentro da largura. [API de zoom por aba](https://developer.chrome.com/docs/extensions/reference/api/tabs#method-setZoom)

Nas primeiras dez pressões de Tab em cada rota, foram observadas 125 paradas de foco. A verificação registrou 12 sobreposições com as barras inferiores nos painéis de Loja e Cliente. Nove ficaram sem ponto visível na grade de amostragem. A checagem adicional pelos retângulos confirmou cobertura integral em três controles nas telas de Clientes e Fichas da Loja. Em seis telas, repetir o ensaio com espaço reservado de rolagem eliminou as 12 sobreposições observadas. [WCAG 2.2 · Foco sem obstrução, nível AA](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)

Em `b63bb354fd05`, a mesma prova com zoom nativo foi repetida sem injetar CSS no navegador. As 13 rotas passaram nas verificações de título e largura, e o teste encontrou 125 paradas de foco sem sobreposição no centro. O campo de mês em Pagamentos ficou visível, mas o ensaio não detectou o seletor de foco nem um contorno CSS nesse ponto. O mesmo digest testado em homologação foi ativado em produção. [Registro da publicação](../release/registro/release-b63bb354fd05.md)

A inspeção visual no release `cd933c2348a1`, em `/cliente/pagamentos` com zoom nativo a 200%, registrou o campo de mês na oitava parada, com seleção do segmento e contorno, e o acionador do calendário na décima, com uma moldura preta em volta do ícone. O foco do acionador nativo permaneceu visível. O elemento externo deixou de corresponder a `:focus-visible` porque o foco estava no controle interno. O teste com NVDA e a cobertura integral por teclado seguem pendentes.

No mesmo release, três jornadas autenticadas passaram sem uso de ponteiro. Operador, Loja e Cliente usaram o link Pular para o conteúdo e receberam foco na região principal. No Operador, a paleta manteve o foco no modal, respondeu a setas, Home, End, Tab e Shift+Tab, fechou com Esc devolvendo o foco e abriu Monitoramento do sistema pelo atalho Ctrl+K e Enter. Na Loja, o menu de Clientes manteve o foco com Tab e Shift+Tab e devolveu o foco ao fechar com Esc. No Cliente, Shift+Tab retornou o foco ao segmento do seletor de mês. As sessões e contas sintéticas foram desativadas.

## Matriz de largura, temas e contraste

No release `cd933c2348a1`, o Chromium em homologação executou 195 cenários com axe-core 4.14.0. A matriz combina 13 rotas públicas e autenticadas, cinco larguras de 360 a 1.440 px e os temas claro, escuro e alto contraste. Todas as rotas mantiveram título visível e ficaram na largura do viewport. As contas sintéticas e suas sessões foram desativadas. [API do axe-core](https://github.com/dequelabs/axe-core/blob/develop/doc/API.md)

- Em 15 cenários de Saúde do sistema, o histórico de falhas precisava de foco próprio. Em seis desses cenários, as divergências do Asaas também precisavam de foco. Ambas as listas podem exceder o espaço disponível.
- No tema claro, nas cinco larguras, o título do cartão de prioridade do Cliente teve contraste de 1,06 para 1 no estado sem pagamentos. O mínimo aplicável a esse título grande é 3 para 1. [WCAG 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
- Os três filtros de período do Painel gerencial mediram 40 px a 768 px de largura e 34 px a 1.280 e 1.440 px, nos três temas. A meta interna para ações verificadas é de 44 px.
- O axe marcou 97 cenários para verificação adicional de contraste. Entre os elementos sinalizados estão textos sobrepostos aos gráficos, formulários e setas decorativas. O relatório automático registra esses pontos como indeterminados.

A leitura de pixels complementou o contraste indeterminado de textos selecionados em `/entrar` e no acesso do Cliente. A prova mede a cor de fundo sob os próprios glifos no Chromium e a cor de texto aplicada pelo navegador. Em 54 medições nos três temas, a 390 e 1.280 px, a menor razão foi 5,95 para 1. Permanecem outras verificações de contraste fora dessa amostra.

Em `6387add79f79`, o axe foi repetido nas três rotas corrigidas, com 45 combinações de tema e largura, sem violações automáticas ou alvos medidos abaixo de 44 px. Em 360 e 1.280 px nos três temas, a lista com 30 falhas recebeu foco visível e rolou com Page Down. Nas mesmas seis combinações, o navegador encontrou as divergências do Asaas com rótulo e lista e entrou por Tab no histórico de integração aberto com Enter. O axe ainda indicou contraste indeterminado em 30 cenários. [Registro da publicação](../release/registro/release-6387add79f79.md)
