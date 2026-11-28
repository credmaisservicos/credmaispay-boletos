# Carga sintética no Postgres

O roteiro F9-08 cria uma base descartável com 3.000 lojas, 300.000 clientes e 1.000.000 de parcelas. Distribui 100 clientes por loja e dez parcelas por venda. Também inclui 100.000 vendas com contrato sintético, 24.000 solicitações na fila, 20.000 operações financeiras de teste, 20.000 eventos de pagamento e 20.000 eventos na fila de webhooks. Os CPFs gerados têm um dígito verificador deliberadamente inválido e os contatos usam `example.invalid`.

## Como repetir

Use PostgreSQL nativo 17 e o módulo Node `pg`, com o mesmo preparador do [teste SQL local](../../scripts/run-sql-tests-local.mjs). O exemplo PowerShell usa os binários temporários já preparados para o teste local.

```powershell
$env:PG_MODULES = Join-Path $env:TEMP 'cmp-master-postgres-tools/node_modules'
$env:PG_BIN = Join-Path $env:PG_MODULES '@embedded-postgres/windows-x64/native/bin'
node scripts/run-load-benchmark-local.mjs --smoke
node scripts/run-load-benchmark-local.mjs
```

O [executor](../../scripts/run-load-benchmark-local.mjs) abre a porta local 54332, aplica as migrations, carrega o [cenário](../../scripts/load-benchmark-seed.sql), coleta estatísticas com `ANALYZE`, mede e encerra o cluster temporário. A modalidade `--smoke` usa 1% dos dados, um cliente e duas amostras por cenário. Uma consulta inválida ou um resultado divergente encerra o executor com erro. A saída 2 indica p95 fora da meta após o término das medições.

Use `--wait-for-measurements` para aguardar uma janela exclusiva depois de preparar a massa. O estágio `waiting-for-measurements` imprime o caminho `releaseFile` dentro do cluster descartável. Crie um arquivo vazio nesse caminho após encerrar as outras cargas. O executor libera as amostras e registra `measurements-released`. Se o sinal não chegar em 15 minutos, encerra o cluster e sai com erro.

### Medir a pilha HTTP

Use um executável local do PostgREST e o servidor standalone de um build do app. O modo HTTP inicia o PostgREST, o emissor de sessão sintética e o app somente nas portas locais 54336 a 54338. O PostgreSQL descartável continua na porta 54332. As requisições exercitam seis páginas autenticadas do Next.js e as três RPCs dos crons. As reservas do webhook são revertidas no PostgREST. Provedores externos ficam fora da medição.

```powershell
$env:POSTGREST_BIN = 'C:/caminho/postgrest.exe'
$env:CM_NEXT_STANDALONE_SERVER = (Resolve-Path .next/standalone/server.js).Path
node scripts/run-load-benchmark-local.mjs --http --smoke
node scripts/run-load-benchmark-local.mjs --http --wait-for-measurements
```

Para reutilizar um build que já embute a URL pública do Supabase, informe o nome do cookie desse projeto em `CM_LOAD_AUTH_COOKIE`. O valor é o nome do cookie, como `sb-api-auth-token`. O executor cria o conteúdo da sessão no processo local. O registro `http-ready` identifica o build e a sessão sintética.

## Protocolo

- Cada cenário usa quatro conexões simultâneas. Cada conexão aquece a consulta uma vez e registra seis amostras. O p95 é a 23ª observação em ordem crescente entre 24 amostras.
- O cronômetro vai do primeiro envio SQL à conclusão da leitura das respostas pelo executor. As operações de reserva de webhooks também incluem abertura da transação e rollback. As listas usam o papel autenticado com permissões de operador e as seleções dos crons usam o papel de serviço. O executor fornece as declarações de sessão de teste no banco.
- O cluster descartável roda com `fsync` desligado. A carga inicial também desliga o commit síncrono. A medição do webhook usa transações revertidas e não representa a latência de uma gravação durável.
- A carga confirma lotes de até 1.500 clientes ou vendas por transação para liberar os bloqueios por CPF do gatilho de retenção. Ela mantém os gatilhos e os limites de bloqueio ativos.
- O diretório de lojas lê todas as páginas de mil unidades e consulta as métricas. A partir da migration `202611270453`, o executor chama uma RPC que devolve um objeto de métricas por unidade em um único array JSON. O executor faz a leitura das páginas e a chamada de métricas em sequência na conexão de cada sessão. A tela dispara as duas operações em paralelo. Revisões anteriores usam chamadas de métricas em grupos de 500 unidades.
- O cenário de vendas inclui contagem, página, enriquecimento e série mensal. A partir da migration `202611270448`, o executor chama a RPC de vendas para compor a página. A partir da `202611270461`, usa a RPC restrita aos totais vendidos para a série do gráfico. A conciliação soma página e resumo. A fila de crédito mede a RPC da página.
- O roteiro original mede a camada SQL e a comunicação local com o Postgres. A modalidade HTTP inclui o PostgREST, o Next.js e uma sessão sintética assinada no processo local. A entrega dos crons, a autenticação pelo provedor e a vazão com parceiros exigem medições próprias.

## Rodada de 27/11/2026

PostgreSQL 17.12 nativo no Windows, AMD Ryzen 5 5600GT com 12 processadores lógicos e 15,4 GiB de memória. O executor aplicou as 435 migrations da revisão `d1e5f241` e conferiu as contagens exatas do cenário completo. A preparação da massa e a verificação das contagens levaram 531,9 segundos. As amostras usaram quatro conexões concorrentes, após o encerramento do navegador, do build e das outras suítes locais.

| Cenário | p50 (ms) | p95 (ms) | Máximo (ms) |
| --- | ---: | ---: | ---: |
| Lojas, lista e métricas | 4.954,5 | **5.195,9** | 5.198,5 |
| Clientes, primeira página sem filtro | 6.887,8 | **31.261,7** | 31.266,2 |
| Clientes, busca pelo nome completo | 221,7 | 246,8 | 249,2 |
| Vendas, página e agregados | 378,1 | 479,2 | 501,5 |
| Fila de análise, primeira página | 212,9 | 239,6 | 241,8 |
| Conciliação, página e resumo | 138,9 | 152,3 | 152,4 |
| Cron de boletos, parcelas candidatas ao carnê | 614,4 | 922,0 | 923,9 |
| Cron de boletos, operações incertas | 5,2 | 8,1 | 8,2 |
| Cron de webhooks, reserva | 1,5 | 2,3 | 2,3 |

As verificações de dados e autorização passaram nos nove cenários. O p95 ficou acima de 1,5 s no diretório de lojas e na lista de clientes sem filtro. O executor mediu 216 amostras e terminou com código 2.

A execução reduzida posterior confirmou os nove cenários com a nova RPC de Vendas. O p95 de Vendas acima pertence à revisão da rodada completa, anterior à RPC.

## Diagnóstico do diretório de lojas

```powershell
node scripts/run-load-benchmark-local.mjs --smoke --explain-stores
```

O modo opcional roda depois das medições de latência. Executa `EXPLAIN ANALYZE` com buffers sobre a página de lojas e sobre o SQL interno da RPC de métricas da primeira rodada. A comparação cria um índice parcial em `installments(store_id) INCLUDE (amount_cents,due_on)` para estados em aberto apenas no banco descartável. Confere se todas as métricas retornadas ficam iguais. Sem `--smoke`, o mesmo modo explica um lote de até 500 lojas sobre a massa completa.

Na rodada diagnóstica com 30 lojas e dez mil parcelas, o banco aplicou 439 migrations. A função de métricas é a mesma da rodada completa.

| Consulta | Tempo (ms) | Blocos em cache | Blocos do acesso às parcelas |
| --- | ---: | ---: | ---: |
| Página de lojas | 4,798 | 92 | — |
| Métricas com os índices atuais | 23,001 | 6.370 | 5.012 |
| Métricas com o índice parcial de cobertura | 22,257 | 6.374 | 5.016 |

O plano de métricas percorreu as parcelas em 30 `Bitmap Heap Scan`. O índice parcial foi escolhido e a leitura do heap permaneceu. Os valores das 30 lojas ficaram iguais. O ganho observado ficou abaixo de 1 ms na consulta reduzida. O índice experimental ficou restrito ao diagnóstico.

## Reteste com paginação de Clientes e métricas de Lojas

A revisão `dd5f44b8` aplicou 441 migrations no mesmo ambiente PostgreSQL 17.12. A preparação e a conferência da massa completa levaram 586,2 segundos. O executor usou as RPCs novas de Clientes, Vendas e Lojas, com quatro sessões e 24 amostras por cenário. Uma suíte SQL em outro cluster local foi encerrada nos primeiros segundos do cenário de Lojas. As demais medições ocorreram após o encerramento dessa suíte e do navegador.

| Cenário | p50 (ms) | p95 (ms) | Máximo (ms) |
| --- | ---: | ---: | ---: |
| Lojas, lista e métricas | 3.897,7 | **4.516,9** | 4.535,8 |
| Clientes, primeira página sem filtro | 874,5 | 1.217,1 | 1.228,7 |
| Clientes, busca pelo nome completo | 204,1 | 210,3 | 217,5 |
| Vendas, página e agregados | 552,3 | **4.270,9** | 4.522,4 |
| Fila de análise, primeira página | 215,9 | 227,4 | 227,5 |
| Conciliação, página e resumo | 91,4 | 106,0 | 106,9 |
| Cron de boletos, parcelas candidatas ao carnê | 559,2 | 862,5 | 864,1 |
| Cron de boletos, operações incertas | 5,3 | 5,8 | 5,8 |
| Cron de webhooks, reserva | 1,5 | 1,8 | 2,1 |

A primeira página de Clientes cumpriu a meta com o saldo calculado após a paginação. Lojas passou a calcular os indicadores em um único agrupamento no banco e reduziu o p95 observado de 5.195,9 para 4.516,9 ms. A amostra mais rápida de Lojas ainda levou 3.750,9 ms. O teste SQL de Lojas confirmou equivalência integral com a consulta anterior em mais de mil unidades, incluindo corte de data de Brasília, venda cancelada, saldo, atraso, fila e bloqueio de adesão.

Vendas ficou abaixo de 1,5 s na mediana e acima no p95. A composição da página mudou entre as rodadas e a primeira usava várias consultas diretas. A causa da variação ainda precisa de diagnóstico. Todas as verificações do executor passaram. Ele terminou com código 2 pelos p95 de Lojas e Vendas. A meta de latência e o teste com a pilha HTTP seguem abertos.

## Diagnóstico dos planos de Vendas

```powershell
node scripts/run-load-benchmark-local.mjs --diagnose-sales
```

Esse modo usa 300 lojas, 30 mil clientes e 100 mil parcelas. Abre quatro sessões novas para cada configuração de `plan_cache_mode` e mede a página e a série mensal separadamente. As faixas abaixo usam as 24 amostras de cada modo após o aquecimento. Com `--smoke`, são 30 lojas, 3 mil clientes e 10 mil parcelas.

| Modo da sessão | Página antes (ms) | Página com a migration 455 (ms) |
| --- | ---: | ---: |
| `auto` | 18–30 | 17–23 |
| `force_custom_plan` | 17–19 | 18–25 |
| `force_generic_plan` | 1.709–1.949 | 18–23 |

A série mensal ficou entre 28 e 49 ms antes da correção e entre 28 e 40 ms depois. O plano genérico forçado reproduziu a lentidão na RPC de página. A troca automática no volume completo continua uma hipótese. A migration `202611270455` determina o plano especializado apenas dentro dessa RPC. O teste SQL de Vendas confirmou o mesmo resultado e a restauração da configuração da sessão após a chamada.

## Diagnóstico do bloqueio por adesão

Em 300 lojas, 100 mil parcelas e quatro conexões, o p95 da consulta de Lojas foi de 167,6 ms. Consultada separadamente, a checagem de bloqueio por unidade ficou em 153,1 ms. A agregação de saldos retornada em JSON ficou em 34,6 ms. Cada número usa 24 amostras próprias. O diagnóstico apontou a repetição da checagem por loja como maior custo nesse recorte.

A migration `202611270456` usa uma visão privada para a mesma regra de cobrança. A consulta de rede obtém os bloqueios em lote, e as ações por unidade continuam usando a checagem individual. O fixture conferiu unidade inativa, carência a partir do lançamento, liberação manual e mensalidade.

## Terceira rodada completa

A revisão `7a886952` aplicou 444 migrations com PostgreSQL 17.12 no mesmo computador. A árvore do executor, da massa, da preparação do banco e das migrations correspondia a esse commit. A preparação e a conferência da massa completa levaram 581,9 segundos. As quatro sessões registraram 24 amostras por cenário, 216 no total. A suíte SQL em outro cluster local continuou processando durante a medição. A validação do app terminou antes do final de Lojas e pode ter coincidido com as primeiras amostras.

| Cenário | p95 inicial (ms) | p95 anterior (ms) | p50 atual (ms) | p95 atual (ms) | Máximo atual (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Lojas, lista e métricas | 5.195,9 | 4.516,9 | 3.491,7 | **5.393,5** | 5.455,4 |
| Clientes, primeira página sem filtro | 31.261,7 | 1.217,1 | 851,0 | **2.334,4** | 2.355,2 |
| Clientes, busca pelo nome completo | 246,8 | 210,3 | 224,5 | 259,5 | 264,5 |
| Vendas, página e agregados | 479,2 | 4.270,9 | 695,7 | **1.825,0** | 1.832,2 |
| Fila de análise, primeira página | 239,6 | 227,4 | 233,5 | 790,3 | 808,7 |
| Conciliação, página e resumo | 152,4 | 106,0 | 100,6 | 161,9 | 168,6 |
| Cron de boletos, parcelas candidatas ao carnê | 922,0 | 862,5 | 598,4 | 895,5 | 1.050,1 |
| Cron de boletos, operações incertas | 8,1 | 5,8 | 5,4 | 6,4 | 6,4 |
| Cron de webhooks, reserva | 2,3 | 1,8 | 1,6 | 2,1 | 2,2 |

As verificações do executor passaram nos nove cenários. O processo terminou com código 2. Lojas, Clientes sem filtro e Vendas ficaram acima da meta de 1,5 s. O p95 observado de Vendas caiu de 4.270,9 para 1.825,0 ms. A primeira rodada de Vendas usava várias consultas diretas, anteriores à RPC paginada. A menor amostra de Lojas levou 3.055,7 ms. Clientes sem filtro variou entre as rodadas e ficou abaixo da meta apenas na segunda. A concorrência da suíte local limita a comparação direta com as outras rodadas. O reteste desses três cenários em uma janela exclusiva e o teste da pilha HTTP seguem abertos.

## Diagnóstico da política de leitura de Lojas

O teste isolou a paginação do diretório e a parte das métricas que consulta a tabela de lojas. Aplicou as 444 migrations de `7a886952` em um cluster descartável e carregou as 3.000 lojas da massa sintética, sem carregar clientes, vendas ou parcelas. Em quatro sessões com a mesma conta fictícia de operador, mediu 24 amostras por recorte antes e depois de avaliar `private.is_operator()` uma vez por instrução SQL.

| Recorte | p95 anterior (ms) | p95 com a migration 459 (ms) |
| --- | ---: | ---: |
| Paginação das 3.000 lojas | 2.414,6 | 46,6 |
| RPC de métricas | 814,4 | 31,6 |
| Paginação e métricas | 3.079,8 | 76,4 |

A migration `202611270459` mantém o operador com acesso ao diretório e a sessão de loja limitada à unidade ativa. Os testes SQL cobriram unidade padrão, troca permitida de unidade, unidade alheia, equipe sem vínculo e acesso anônimo. O teste de carga completo ainda precisa medir o custo das agregações sobre um milhão de parcelas.

## Quarta rodada completa em janela exclusiva

O cluster aplicou as 446 migrations da revisão `38dd3a97`, com a massa e a preparação do banco do mesmo commit. O executor `faff27fb` acrescentou somente a pausa explícita entre o preparo e as medições. A massa completa levou 615,1 segundos para preparar e conferir. A liberação das amostras ocorreu depois do encerramento do navegador, do build e da suíte SQL. Cada cenário usou as mesmas quatro sessões e 24 amostras, 216 no total.

| Cenário | p50 (ms) | p95 (ms) | Máximo (ms) |
| --- | ---: | ---: | ---: |
| Lojas, lista e métricas | 432,4 | 888,2 | 891,8 |
| Clientes, primeira página sem filtro | 934,8 | 1.117,9 | 1.144,9 |
| Clientes, busca pelo nome completo | 205,4 | 216,7 | 217,5 |
| Vendas, página e agregados | 392,6 | **3.366,6** | 3.385,5 |
| Fila de análise, primeira página | 214,0 | 235,1 | 235,3 |
| Conciliação, página e resumo | 93,8 | 105,7 | 106,7 |
| Cron de boletos, parcelas candidatas ao carnê | 589,0 | 879,0 | 936,8 |
| Cron de boletos, operações incertas | 8,0 | 9,3 | 9,5 |
| Cron de webhooks, reserva | 1,2 | 1,6 | 1,7 |

Lojas e a primeira página de Clientes cumpriram a meta de p95 abaixo de 1,5 s com 3.000 lojas, 300 mil clientes e um milhão de parcelas. O executor validou os resultados dos nove cenários e terminou com código 2 porque Vendas ficou acima da meta. A diferença entre mediana e p95 de Vendas persistiu com o plano especializado da RPC de página. O diagnóstico dessa variação e o teste da pilha HTTP seguem abertos.

## Série de totais vendidos e quinta rodada em janela exclusiva

A sondagem em 300 lojas e 100 mil parcelas confirmou que a RPC de página usava o plano especializado da migration 455, inclusive quando a sessão solicitava um plano genérico. Depois do aquecimento, a chamada da página levou de 9 a 16 ms e a série mensal de 30 a 54 ms. O plano genérico da série estimou quatro parcelas para um grupo que processou 10.796 e usou outro acesso à tabela de vendas.

O diagnóstico em volume completo preservou o cluster descartável entre as comparações. Aplicou as 446 migrations de `38dd3a97` e conferiu 3.000 lojas, 300 mil clientes, 100 mil vendas e um milhão de parcelas em 665,2 segundos. Usou quatro sessões, uma execução de aquecimento e seis amostras por sessão e configuração. No modo automático, a sequência de página e série antigas registrou p95 de 490 ms. Com plano genérico forçado na sessão, o p95 combinado foi de 2.697 ms. A série chegou a 2.681 ms e a página a 28 ms. Os planos internos da série ampla usaram ordenação em disco. Um plano genérico leu 7.243 blocos de fora do cache compartilhado do PostgreSQL e 319 blocos temporários. Forçar o plano especializado apenas dentro da função ampla reduziu o p95 combinado da sessão genérica para 805 ms no teste da mesma base.

A página de Vendas consome apenas o mês e o total vendido. A migration `202611270461` fornece esses dois campos por uma RPC dedicada. Os painéis que usam propostas ou parcelas continuam consultando a série ampla. A consulta do gráfico devolveu os mesmos 12 pontos da série ampla na visão da rede e com uma unidade filtrada. No teste avulso, o plano só de vendas usou 2.636 blocos em cache, sem leituras de fora do cache ou temporárias.

O executor mediu os mesmos nove cenários duas vezes na base preservada com a migration 461 aplicada. Cada execução usou 216 amostras e validou todos os resultados. A primeira terminou com código 2 devido ao p95 de Clientes sem filtro. A segunda terminou com código 0.

| Cenário | p95 da 1ª execução (ms) | p95 da 2ª execução (ms) |
| --- | ---: | ---: |
| Lojas, lista e métricas | 482,1 | 432,4 |
| Clientes, primeira página sem filtro | **1.665,9** | 1.358,2 |
| Clientes, busca pelo nome completo | 214,4 | 256,4 |
| Vendas, página e agregados | 100,7 | 104,3 |
| Fila de análise, primeira página | 849,8 | 567,3 |
| Conciliação, página e resumo | 92,1 | 99,2 |
| Cron de boletos, parcelas candidatas ao carnê | 797,8 | 770,9 |
| Cron de boletos, operações incertas | 8,0 | 8,3 |
| Cron de webhooks, reserva | 1,9 | 2,0 |

O máximo de Clientes sem filtro foi de 5.427,0 ms na primeira execução e 1.374,7 ms na segunda. Uma execução atingiu p95 abaixo de 1,5 s nos nove cenários SQL. A variação observada em Clientes sem filtro e o teste da pilha HTTP seguem registrados para validação posterior.

## Primeira rodada HTTP de 28/11/2026

A rodada usou o build `YdCtHv2SWteyWTVtN9VO7` da publicação `86e52bb71d21`, PostgREST 14.8 e PostgreSQL 17.12 em Windows. O processo aplicou 477 migrations e conferiu 3.000 lojas, 300.000 clientes, 100.000 vendas e 1.000.000 de parcelas. A preparação levou 740,9 segundos. Quatro requisições concorrentes aqueceram e mediram cada cenário com a mesma conta sintética.

| Cenário | Amostras | p50 (ms) | p95 (ms) | Máximo (ms) |
| --- | ---: | ---: | ---: | ---: |
| Lojas | 24 | 903,8 | 1.013,5 | 1.085,7 |
| Clientes sem filtro | 24 | 1.783,1 | 2.417,8 | 2.448,0 |

A medição foi interrompida na validação da busca por nome. O executor exigia um único resultado e a consulta também considera o trecho numérico da entrada. A versão do executor que verifica o nome na lista passou na amostra de 1% nos nove cenários. A primeira página de Clientes exige correção e uma nova rodada completa. [PostgREST nativo](https://docs.postgrest.org/en/stable/explanations/install.html)

### Diagnóstico de Clientes sem filtro

Uma base isolada com 3.000 lojas e 300.000 clientes permitiu comparar as duas consultas no mesmo ambiente. A prova usou 24 amostras por versão em quatro sessões. O plano anterior agregou os cadastros dos 300.000 CPFs antes de paginar. A migration `202611280491` conta todos os CPFs, ordena a página pelo nome e agrega apenas os cadastros dos 50 CPFs da página.

| Consulta | p50 (ms) | p95 (ms) | Máximo (ms) |
| --- | ---: | ---: | ---: |
| Migration 451 | 1.303,2 | 1.490,6 | 1.650,4 |
| Migration 491, índices existentes | 361,4 | 780,0 | 789,9 |
| Migration 491, índice de cobertura experimental | 351,9 | 954,5 | 958,3 |

A comparação devolveu os mesmos resultados na primeira e na última página, na busca pelo nome e no filtro de aniversariantes. Os fixtures cobrem CPF com cadastro em mais de uma loja, saldos agregados, desempate por data e ID e máscara para o perfil financeiro. O diagnóstico isolou Clientes. A medição HTTP com vendas e parcelas aguarda nova execução.

### Segunda rodada HTTP com a massa completa

O commit `e659411226b8` e o build `UH7iTj9SIlaRtrVALIMM-` foram usados no Next.js standalone com PostgREST 14.8 e PostgreSQL 17.12 nativos. A sessão assinada foi criada pelo executor. A preparação aplicou 478 migrations e confirmou 3.000 lojas, 300.000 clientes, 100.000 vendas, 1.000.000 de parcelas, 24.000 solicitações na fila e 20.000 eventos em cada conjunto financeiro. A preparação levou 655 segundos.

| Cenário | p50 (ms) | p95 (ms) | Máximo (ms) |
| --- | ---: | ---: | ---: |
| Lojas, lista e métricas | 856,7 | 953,3 | 958,1 |
| Clientes, primeira página sem filtro | 485,0 | 594,7 | 619,4 |
| Clientes, busca pelo nome completo | 313,0 | 382,6 | 395,3 |
| Vendas, página e agregados | 400,3 | 457,5 | 462,7 |
| Fila de análise | 754,4 | 1.036,9 | 1.043,4 |
| Conciliação, página e resumo | 309,0 | 344,3 | 344,4 |
| Cron de boletos, seleção para o carnê | 672,1 | 997,9 | 1.011,4 |
| Cron de boletos, operações incertas | 11,6 | 15,3 | 15,6 |
| Cron de webhooks, reserva revertida | 3,1 | 11,7 | 11,8 |

Os nove cenários passaram em 216 medições, com quatro requisições concorrentes e 24 amostras por cenário. O executor confirmou os resultados e saiu com código 0. Os 250 arquivos SQL passaram. Em homologação, o navegador com MFA confirmou que dois cadastros do mesmo CPF resultaram em uma única linha na primeira página, com o nome mais recente, as duas unidades e CPF mascarado para o perfil financeiro.

## Filas de análise no Monitoramento do sistema

O commit `fe4c290c30e9` foi medido em PostgreSQL nativo descartável, com 24.000 fichas e 24.000 extratos sintéticos elegíveis. A preparação inicial com a criação de cada ficha pelo fixture excedeu o tempo de espera. A segunda preparação inseriu as linhas em lote com os gatilhos desativados apenas na sessão descartável. As consultas foram medidas depois de restaurar a configuração normal da sessão. Cada cenário teve aquecimento e sete medições. A versão anterior de `system_health` foi executada na mesma base temporária.

| Consulta | Mediana, ms | Máximo observado, ms |
| --- | ---: | ---: |
| Saúde antes dos dois totais | 5,1 | 6,8 |
| Saúde com os dois totais | 135,8 | 144,3 |
| Contagem de pareceres | 32,8 | 34,6 |
| Contagem de extratos | 54,1 | 56,5 |
| Amostra de 50 pareceres | 52,0 | 64,7 |
| Amostra de 40 extratos | 106,8 | 124,6 |

Em homologação, o operador sintético com MFA nativo conferiu no painel os dois números retornados pela RPC autenticada. A conta e o vínculo foram removidos. Um fixture separado em transação revertida confirmou 203 pareceres e 201 extratos, a ordem dos workers, o limite de 200 e o bloqueio da consulta global para a loja.
