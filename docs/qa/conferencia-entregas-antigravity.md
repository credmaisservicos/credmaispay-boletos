# Conferência das entregas em 28/11/2026

## Histórico confirmado

| Entrega | Evidência | Situação |
| --- | --- | --- |
| Estoque em colaboração com o Claude | O commit `9b4d1326` declara a coautoria e é ancestral de `9298c71e3d42`. O ajuste posterior manteve o envio nativo do formulário e restringiu variações ao produto selecionado. | Publicado às 02h27. |
| Proteção de contratos na limpeza de QA | O Claude corrigiu a limpeza no Antigravity para reconhecer os marcadores sintéticos. O Codex conferiu o diff e a mudança de `tests/e2e/cleanup.sql` em `41f4c8ed`, que preserva o modelo contratual do sistema. | Versionado no histórico que chegou à produção. |
| Vencidas e página de erro | Histórico da venda paginado, busca preservada e nonce incluído na página 404. | Publicado em `9203e430a558` às 02h58. |
| Vendas pagas | Catálogo do caixa paginado, fila de leituras de código de barras e tratamento de correspondência ambígua. A venda sintética conferiu os movimentos de estoque. | Publicado em `b1778597f237` às 03h35. |
| Repasses | Calendário agrega por dia de Brasília e pagina os créditos. O navegador com MFA nativo conferiu o total e a última página. | Publicado em `ae379df035db` às 04h07. |
| Comunicados | Histórico paginado, contagens por loja e edição e cancelamento restritos à administração. Contas sintéticas financeira e administrativa passaram no navegador com MFA nativo. | Publicado em `a603826f3123` às 04h38. |
| Primeiro acesso e modo offline do Cliente | Contrato vigente pendente na entrada do representante, recuperação de desafio vencido, migração do cache e código copiado vinculado à sessão. | Publicado em `e89c00050040` às 04h41. |
| Variantes em Nova solicitação | Leitura paginada e vinculada à unidade. O navegador abriu um produto fora dos primeiros 200 e selecionou a última das 1.001 variantes com MFA nativo. | Publicado em `6fd686939e1e` às 04h51. |
| Fila offline da Rua | Duas fichas cifradas foram recuperadas após recarregar e enviadas com MFA nativo. A tela manteve um terceiro rascunho e os dois recibos. | Publicado em `86e52bb71d21` às 05h25. [Registro](../release/registro/release-86e52bb71d21.md) |
| Data de nascimento das fichas | A ficha pública e a da Rua retornam o campo inválido para corrigir. O reenvio preserva o protocolo quando a data de calendário já era aceita. | Publicado em `677d7d606383` às 05h49. [Registro](../release/registro/release-677d7d606383.md) |
| Primeira página de Clientes | Pagina por CPF antes de agregar cadastros. A homologação com MFA confirmou a máscara do Financeiro e as duas unidades do mesmo CPF. Na massa completa, os nove cenários HTTP ficaram abaixo de 1,5 s. | Publicado em `e659411226b8` às 06h07. [Registro](../release/registro/release-e659411226b8.md) |
| Monitoramento da análise de IA | A rota registra falhas de configuração e leitura da fila e devolve erro se o registro da execução falhar. Preserva os resultados já calculados. | Publicado em `a19162cd5eaf` às 06h19. [Registro](../release/registro/release-a19162cd5eaf.md) |
| Validação no cadastro manual | Formulário reusa a validação de nascimento. A função de cadastro exige CPF e e-mail válidos na criação e permite corrigir cadastro antigo. | Publicado em `7f39f0f6026b` às 06h36. [Registro](../release/registro/release-7f39f0f6026b.md) |
| Monitoramento do Pix Automático | A rotina preserva as contagens de débitos e retorna erro se falhar a gravação do registro da execução. | Publicado em `86cfa1f982c6` às 06h38. [Registro](../release/registro/release-86cfa1f982c6.md) |
| Saúde do sistema e Caixa de entrada | A Caixa, o painel e o cron interpretam juntos as rotinas configuradas, desativadas e pausadas. O agendador de homologação recuperou a execução da fila do Asaas Sandbox. | Publicado em `31262a47eb01` às 06h53. [Registro](../release/registro/release-31262a47eb01.md) |
| Totais da fila de análise | O painel mostra separadamente pareceres e extratos disponíveis. A homologação com MFA confirmou os valores do banco e a limpeza da conta sintética. | Publicado em `fe4c290c30e9` às 07h10. [Registro](../release/registro/release-fe4c290c30e9.md) |
| Proteção da anonimização no cadastro manual | O formulário e a função reservam o nome de anonimização, preservam o cadastro anonimizado e permitem corrigir o homônimo histórico com contato. | Publicado em `d8e3720a89a1` às 07h24. [Registro](../release/registro/release-d8e3720a89a1.md) |
| E-mail no cadastro manual | Edição rejeita novo endereço inválido e preserva o endereço histórico ao salvar outros dados. O navegador com MFA confirmou a correção e duas edições auditadas. | Publicado em `b89429162f3e` às 07h51. [Registro](../release/registro/release-b89429162f3e.md) |
| Monitoramento dos resumos mensais | A fila usa a mesma elegibilidade do worker. O operador com permissão de saúde pode acompanhar as falhas de execução. A execução automática foi registrada em produção. | Publicado em `066355a3ff74` às 08h22. [Registro](../release/registro/release-066355a3ff74.md) |
| Privacidade em tela estreita e política de conteúdo | A página cabe em 320 px. O HTML dos painéis preserva o nonce ao passar pela borda. A matriz autenticada confirmou as correções nos quatro navegadores de desktop. | Publicado em `8ee94171b51c` às 08h43. [Registro](../release/registro/release-8ee94171b51c.md) |
| CEP de fichas e envio explícito na Rua | A ficha pública sinaliza o CEP incompleto e aceita a correção com o mesmo identificador. Na fila da Rua, a revisão abre sem enviar e a confirmação só aparece após o clique de envio. | Publicado em `dfb8cfd10136` às 09h17. [Registro](../release/registro/release-dfb8cfd10136.md) |
| Foco visível com zoom de 200% | A rolagem reserva espaço para as barras fixas. No Chromium em homologação, 13 rotas passaram e nenhuma das 125 paradas de teclado amostradas apresentou sobreposição. | Publicado em `b63bb354fd05` às 09h44. [Registro](../release/registro/release-b63bb354fd05.md) |
| Base Linux da contingência de publicação | A imagem passou de 177 para 99 camadas, com módulos e documentos iguais aos da anterior. Os dois PDFs protegidos passaram por conferência autenticada. | Publicado em `cd933c2348a1` às 10h00. [Registro](../release/registro/release-cd933c2348a1.md) |
| Contraste e rolagem por teclado | A versão corrigiu o título do cartão do Cliente, os alvos dos filtros do Painel e o foco das regiões roláveis em Saúde. Passaram 45 cenários nas três rotas. | Publicado em `6387add79f79` às 10h19. [Registro](../release/registro/release-6387add79f79.md) |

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

O pedido de revisão da importação F6-03 foi registrado na conversa do Claude no Antigravity às 05h21. A sessão devolveu erro 402 de saldo. Às 07h42, enviei pelo Antigravity o registro da homologação e um pedido de revisão somente leitura de F1-13. A conversa registrou a mensagem e apresentou novamente o erro 402. A conferência local apontou o mesmo commit e 529 entradas no status do Git. [Inventário completo de entregas](../prompts-entrega/STATUS.md)

## Cobertura do inventário após a publicação da Rua

Os 254 identificadores nas primeiras colunas das tabelas do plano mestre aparecem no inventário. O inventário inclui ainda 14 itens de credenciamento da fase 16 e nove de publicação da fase 17. Entre os 254 do plano, 153 usam uma situação iniciada por “Feito localmente” e 36 usam uma situação iniciada por “Parcial”. A situação registrada descreve a evidência de cada tarefa. A tabela acima confirma as entregas cuja publicação foi conferida nesta auditoria. [Plano mestre](../PLANO-MESTRE-CODEX.md) · [Inventário por tarefa](../prompts-entrega/STATUS.md)

## Recibos de banco na publicação a19162cd5eaf

Os 204 recibos de cada ambiente têm o mesmo hash e correspondem aos arquivos do commit publicado. Entre as 151 linhas do inventário iniciadas por “Feito localmente”, 83 têm comprovante para todas as migrations citadas, 67 omitem número completo de migration e uma cita uma migration histórica sem recibo. A contagem é por linha, inclusive quando ela agrupa mais de um item.

No item F15-04, o gatilho que bloqueia o cancelamento de venda com cobrança Asaas ativa está habilitado em homologação e produção, com a mesma definição da função nos dois bancos. O arquivo histórico 202611220241 segue sem recibo. A conferência estabelece a presença do objeto. A homologação financeira tem evidências próprias. [Homologação Asaas](homologacao-asaas.md)

## Estrutura conferida nos dois bancos

Na versão `d8e3720a89a1`, os catálogos de `public`, `private` e `ops` coincidiram entre produção e homologação. Comparei 1.368 rotinas e 5.842 itens de estrutura, incluindo tabelas, colunas, restrições, índices, gatilhos, políticas e views. As permissões efetivas de `anon`, `authenticated` e `service_role` coincidiram.

O PostgreSQL 17.12 descartável, reconstruído a partir do candidato da migration 495, encontrou o mesmo conjunto. A função de cadastro manual refletiu a alteração candidata. Nos outros oito itens, as diferenças vieram da qualificação de funções do `pgcrypto` e dos aliases exibidos pelo PostgreSQL 15.8. A qualificação de `pgcrypto` coincidiu com o mesmo `search_path`. A conferência cobre a estrutura atual e os acessos consultados. O histórico permanece com 274 arquivos sem recibo individual. [Registro da publicação](../release/registro/release-d8e3720a89a1.md)

## Ensaio de desativação do piloto

Duas lojas sintéticas testaram o piloto de métricas no banco de homologação do release `7f39f0f6026b`. A unidade incluída registrou os eventos, e a outra ficou fora da coleta. Depois da desativação, a importadora concluiu outro lote, os eventos anteriores ficaram preservados e a alteração apareceu no histórico. A transação foi revertida e o ambiente confirmou o mesmo estado desligado e a mesma revisão. A D18 continua necessária para iniciar a operação com unidades reais. A consulta dos dois bancos confirmou `metricas_de_uso` e `network_fee_pix` desligados, na revisão zero e sem unidades incluídas. O credenciamento também tem zero unidades com o piloto habilitado.

## Auditoria local das dependências

O comando `pnpm audit --prod` encontrou um aviso moderado em `uuid@8.3.2`, trazido pelo ExcelJS, e nenhum aviso de severidade alta ou crítica no lockfile atual. O app não chama a biblioteca diretamente. A implementação instalada de ExcelJS usa `v4()`, método fora do escopo do aviso. O relatório externo de segurança continua pendente. [Aviso do mantenedor](https://github.com/advisories/GHSA-w5hq-g745-h8pq)

## Conferência das fontes contratuais

A busca no Google Drive conectado pelo nome da securitizadora, pelo CNPJ e pelo credenciamento não retornou comprovante cadastral, minutas aprovadas ou condições assinadas. O arquivo do plano mestre é uma fonte de requisitos. A consulta oficial localizada não devolveu um comprovante para a conferência nesta rodada. A confirmação do arranjo que concede o crédito, as condições das unidades e os dois avais continuam pendentes. [Receita Federal](https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/Cnpjreva_S.aspx) · [Consulta de instituições do Banco Central](https://www.bcb.gov.br/meubc/encontreinstituicao)

## Matriz de navegadores em homologação

A rodada inicial usou o release `066355a3ff74` com 10 rotas, seis larguras e quatro navegadores. Foram 220 sucessos em 240 verificações. As sessões sintéticas do operador e do dono de loja usaram Supabase Auth com segundo fator. A sessão do Cliente veio do fluxo de confirmação do próprio app. Ao término, as contas e a loja foram desativadas e os acessos revogados.

Nas quatro engines, `/privacidade` excedeu a largura de 320 px em 17 px. O WebKit do Windows também registrou erros durante navegações. A rodada focada reproduziu falhas do coletor da Cloudflare no endpoint `/cdn-cgi/rum`. O painel do operador gerou aviso `script-src-elem` pelo script de decodificação de e-mails inserido pela Cloudflare. A rodada inicial registrou 24 avisos da política em observação. [Ofuscação de e-mails](https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/) · [Coletor da Cloudflare](https://developers.cloudflare.com/fundamentals/reference/cdn-cgi-endpoint/)

O release `8ee94171b51c` passou nas 72 verificações de cada navegador com Chrome, Edge e Firefox. Na primeira rodada do WebKit, três verificações tiveram falhas de requisições RSC durante a navegação rápida e seis erros do coletor foram identificados separadamente. Com uma página por rota e largura e espera dos recursos, o WebKit passou nas 72 verificações, sem falhas RSC ou do coletor. As quatro rodadas aceitas somam 288 verificações e zero avisos da CSP. A matriz final também incluiu termos e exclusão de conta. O teste em Safari iOS físico continua pendente. [Registro da publicação](../release/registro/release-8ee94171b51c.md)
