# Acessibilidade dos painéis

Em `843af64e`, o Edge local abriu quatro telas da Loja, quatro do Operador e três do Cliente. A rodada usou dados fictícios e três larguras, de 390, 640 e 1.280 px. As 33 navegações preservaram o título, a região principal e o primeiro foco visível por Tab. A árvore de acessibilidade mostrou nomes para todos os controles verificados. A página ficou na largura da janela e o console não apresentou erros.

| Painel | Telas |
| --- | --- |
| Loja | Balcão, Fichas online, Solicitações e Produtos |
| Operador | Fila, Lojas, Vendas e Crédito pré-aprovado |
| Cliente | Início, Pagamentos e Mais |

## Como repetir

Com o standalone da revisão em loopback e o modo de prévia local habilitado, execute `node tests/e2e/panel-accessibility-smoke.mjs http://127.0.0.1:3139`. O script mede largura, foco inicial, árvore de acessibilidade e console. Também lista controles pequenos e textos que precisam de conferência. A largura de 640 px aproxima o espaço disponível numa tela de 1.280 px a 200%. O ensaio de zoom nativo continua pendente.

## Achados

- A verificação automática marcou o texto da aba Catálogo em Produtos. Ela lê o fundo dos elementos e seus ancestrais. Neste componente, a cápsula do item ativo é desenhada por um pseudo-elemento do navegador. A cor e a posição efetivas, inclusive durante a troca de abas, precisam de conferência visual.
- A seleção em lote de Fichas e Solicitações tinha uma caixa nativa de 20 × 20 px. A correção `a75544e7` mantém o controle nativo e amplia a área acionável para 44 × 44 px com uma etiqueta. Passaram 37 testes Node do recorte e lint. A nova medida no navegador ainda precisa ser conferida no mesmo build.
- O relatório automático apontou outros controles pequenos em 22 das 33 navegações. A análise por controle precisa considerar o espaço entre alvos e as exceções para links dentro de texto. [WCAG 2.2 · Tamanho mínimo do alvo](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)

O ensaio com NVDA, o zoom nativo, o percurso completo por teclado, a conferência da troca de abas e os demais achados pendentes permanecem no escopo F13-03. [Critérios de aceitação](../audit/ACCEPTANCE-CRITERIA.md)
