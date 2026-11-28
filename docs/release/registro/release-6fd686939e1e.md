# Publicação de 6fd686939e1e

## Aplicação e validação

- Nova solicitação lê as variantes ativas apenas para os produtos da unidade que aparecem na seleção ou chegam vinculados. Os lotes começam em paralelo com as configurações independentes e a busca de pré-aprovação. A leitura usa ordem estável e percorre todas as páginas de cada lote.
- Os testes chegaram à variante 20.001 e à segunda leva de produtos. Uma falha após a primeira página impede a abertura de uma proposta retomada com dados incompletos. A revisão independente confirmou o isolamento da unidade e o tratamento da retomada.
- Passaram lint, build com tipos e 1.766 testes Node. A base já havia passado em 250 arquivos SQL. As migrations, os testes do banco e o lockfile conferem com a base.

## Homologação

- A imagem isolada respondeu nos logins, arquivos estáticos e prévias. Em homologação, um navegador com MFA nativo abriu a proposta pelo produto fora dos primeiros 200. O formulário carregou 1.001 variantes, selecionou a última e conferiu o preço de R$ 123,45. O produto de outra unidade foi recusado.
- O roteiro deixou zero propostas de teste. A limpeza conferiu zero produtos sintéticos restantes, lojas de teste ativas e sessões de teste ativas.

## Ativação

- O commit `6fd686939e1edc59c574344ea37e2bedd91416d1` e a tag `release-6fd686939e1e` apontam para a mesma versão no GitHub. O pacote tem SHA-256 `303db3fb36d2f2a0e3b0038320301ae352ec345ebf27756d408398787506fa29`. A imagem tem digest `sha256:5d29b73ea3ee781414089b1d6396f3651f840c8249fefd3b0af498b27e300401`.
- Homologação recebeu a imagem às 04h50 e produção às 04h51 de Brasília. A base `e89c00050040` passou em três novas checagens de saúde antes da troca. O release não acrescentou migrations. Os dois bancos mantiveram 202 comprovantes até a migration 489.
- O backup de homologação tem SHA-256 `7efb7b4aef6246241042f654f658f9b7418a268dee55d47ecab729ef678de5f2`. O de produção tem SHA-256 `8d566a0dce11070e28f002b0a539f835c11bfe4a081ecb444c5f24783ad0fa21`. O arquivo de rollback tem SHA-256 `ec65374f4fb10ce3b5b945ca4f6c59925444f50271e011fdc9dc7a2bf1bd1df2`. A imagem anterior foi recarregada do arquivo e conferida pelo digest.
- Os contêineres de homologação e produção responderam com prontidão. Os painéis públicos mantiveram HTTP 503 de manutenção e a API respondeu HTTP 401 ao acesso anônimo.
- A produção passou em três checagens após a ativação, até 04h52 de Brasília, com prontidão confirmada, zero erros de aplicação e zero webhooks Asaas pendentes ou atrasados.
