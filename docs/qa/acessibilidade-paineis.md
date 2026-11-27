# Acessibilidade dos painéis

No standalone local de `391641c6`, o Edge passou nas 33 navegações do teste com dados fictícios, em 390, 640 e 1.280 px. Todas as páginas exibiram um título na região principal, receberam foco visível no primeiro Tab e ficaram dentro da largura da janela. A árvore de acessibilidade expôs nomes para todos os controles verificados. O console permaneceu sem erros.

| Painel | Telas |
| --- | --- |
| Loja | Balcão, Fichas online, Solicitações e Produtos |
| Operador | Fila, Lojas, Vendas e Crédito pré-aprovado |
| Cliente | Início, Pagamentos e Mais |

## Como repetir

Com o standalone da revisão em loopback e o modo de prévia local habilitado, execute `node tests/e2e/panel-accessibility-smoke.mjs http://127.0.0.1:3139`. O script põe a aba em primeiro plano e espera por um título visível, depois mede largura, foco inicial, árvore de acessibilidade e console. Também lista controles pequenos e textos que precisam de conferência. A largura de 640 px aproxima o espaço disponível numa tela de 1.280 px a 200%. O ensaio de zoom nativo continua pendente.

## Achados

- A aba Catálogo chegou a exibir texto branco sobre fundo branco durante a troca de abas. A cor de fundo agora fica no próprio item ativo. O Edge conferiu a troca em 390, 640 e 1.280 px e a cor nos temas claro, escuro e de alto contraste em `811f1395`.
- Em `391641c6`, a árvore mostrou a tabela de Fichas com 5 cabeçalhos e 15 células de dados e a de Solicitações com 6 cabeçalhos e 78 células de dados nas três larguras. Todos os rótulos da seleção em lote mediram pelo menos 44 × 44 px e Solicitações exibiu uma única caixa acessível para selecionar a página inteira.
- Na reprodução inicial de Solicitações a 1.280 px, o Edge headless marcou a aba como oculta. O HTML já continha a tabela, mas o navegador suspendeu o quadro de renderização usado pelo React para revelar o conteúdo. Trazer a aba à frente revelou a tabela na mesma navegação. O script atualizado mantém as mesmas verificações da tabela e exige também que a aba e o título estejam visíveis.
- O relatório automático apontou outros controles pequenos em 20 das 33 navegações. A análise por controle precisa considerar o espaço entre alvos e as exceções para links dentro de texto. A amostra automática de contraste teve seis textos sobre fundos fora do alcance da medição. [WCAG 2.2 · Tamanho mínimo do alvo](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
- No build limpo `dcc31a3d`, passaram as 33 navegações. A busca do cabeçalho tem pelo menos 44 px de altura e foco visível quando aparece. O teste também confirmou que o campo fica oculto nas larguras estreitas previstas. A rolagem por teclado e a impressão de tabelas passaram. Antes do build limpo, os arquivos estáticos do checkout reutilizado ainda serviam CSS anterior sem a regra de impressão.
- No build limpo `eac53460`, o roteiro `store-catalog-profile-layout.mjs` confirmou que Cadastro oficial fica para consulta e que apenas telefone, e-mail e WhatsApp são editáveis em Dados da loja. Na prova a 390 e 1.280 px, os botões do perfil e do logo se alinham conforme a largura, a busca do catálogo tem espaço próprio e o cadastro de produto mantém rótulos associados. A origem HTTPS fictícia serve apenas para montar o QR e o endereço de divulgação.

O ensaio com NVDA, o zoom nativo, o percurso completo por teclado e os demais achados pendentes permanecem no escopo F13-03. [Critérios de aceitação](../audit/ACCEPTANCE-CRITERIA.md)
