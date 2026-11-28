# Conferência das entregas em 28/11/2026

## Histórico confirmado

| Entrega | Evidência | Situação |
| --- | --- | --- |
| Estoque em colaboração com o Claude | O commit `9b4d1326` declara a coautoria e é ancestral de `9298c71e3d42`. O ajuste posterior manteve o envio nativo do formulário e restringiu variações ao produto selecionado. | Publicado às 02h27. |
| Vencidas e página de erro | Histórico da venda paginado, busca preservada e nonce incluído na página 404. | Publicado em `9203e430a558` às 02h58. |
| Vendas pagas | Catálogo do caixa paginado, fila de leituras de código de barras e tratamento de correspondência ambígua. A venda sintética conferiu os movimentos de estoque. | Publicado em `b1778597f237` às 03h35. |
| Repasses | Calendário agrega por dia de Brasília e pagina os créditos. O navegador com MFA nativo conferiu o total e a última página. | Publicado em `ae379df035db` às 04h07. |
| Comunicados | Histórico paginado, contagens por loja e edição e cancelamento restritos à administração. Contas sintéticas financeira e administrativa passaram no navegador com MFA nativo. | Publicado em `a603826f3123` às 04h38. |
| Primeiro acesso e modo offline do Cliente | Contrato vigente pendente na entrada do representante, recuperação de desafio vencido, migração do cache e código copiado vinculado à sessão. | Publicado em `e89c00050040` às 04h41. |
| Variantes em Nova solicitação | Leitura paginada e vinculada à unidade. O navegador abriu um produto fora dos primeiros 200 e selecionou a última das 1.001 variantes com MFA nativo. | Publicado em `6fd686939e1e` às 04h51. |

Horários de Brasília. [Estoque](../release/registro/release-9298c71e3d42.md) · [Vencidas](../release/registro/release-9203e430a558.md) · [Vendas pagas](../release/registro/release-b1778597f237.md) · [Repasses](../release/registro/release-ae379df035db.md) · [Comunicados](../release/registro/release-a603826f3123.md) · [Primeiro acesso e modo offline](../release/registro/release-e89c00050040.md) · [Propostas](../release/registro/release-6fd686939e1e.md)

## Checkout compartilhado

O checkout do Antigravity estava no commit `b1bd14fd2864`, ancestral de `ae379df035db`. O Git registrou 529 entradas no status normal. A comparação expandiu arquivos não rastreados e origens de renomeação para 547 caminhos. A leitura preservou os arquivos e o índice original.

| Comparação com a produção `ae379df035db` | Caminhos |
| --- | ---: |
| Conteúdo ou remoção já idênticos ao publicado | 173 |
| Produção e checkout alteraram o caminho desde a base | 351 |
| Somente o checkout divergiu do conteúdo publicado | 6 |
| Arquivos que aparecem apenas no checkout | 17 |

A contagem compara conteúdo por arquivo. Ela não atribui autoria às mudanças locais nem demonstra equivalência funcional entre versões diferentes. A revisão dos 23 caminhos exclusivos encontrou, entre outros itens, rascunhos de migrations históricas, workflows locais, uma alteração no modo offline do Cliente e uma proposta para liberar a reserva de Pix após erro. O modo offline foi adaptado em um checkout separado. A liberação de reserva ficou em revisão porque uma consulta ao QR pode falhar depois de o provedor já criar a cobrança.

O ambiente do Claude no Antigravity exibiu erro 402 de saldo na consulta. [Inventário completo de entregas](../prompts-entrega/STATUS.md)

## Conferência das fontes contratuais

A busca no Google Drive conectado pelo nome da securitizadora, pelo CNPJ e pelo credenciamento não retornou comprovante cadastral, minutas aprovadas ou condições assinadas. O arquivo do plano mestre é uma fonte de requisitos. A consulta oficial localizada não devolveu um comprovante para a conferência nesta rodada. A confirmação do arranjo que concede o crédito, as condições das unidades e os dois avais continuam pendentes. [Receita Federal](https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/Cnpjreva_S.aspx) · [Consulta de instituições do Banco Central](https://www.bcb.gov.br/meubc/encontreinstituicao)
