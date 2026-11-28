# Publicação de ae379df035db

## Aplicação e homologação

- Repasses calcula o calendário mensal e os créditos do dia no banco. A tela preserva os valores por data de Brasília e mostra dez créditos por página. A leitura segue a unidade ativa, a permissão financeira e o bloqueio da loja.
- A prova em Postgres isolado calculou 1.203 créditos, conferiu centavos e última página, distinguiu os dois lados da virada do dia e confirmou a recusa para loja bloqueada e perfil sem acesso.
- No navegador de homologação com MFA, 25 créditos sintéticos somaram R$ 237,50. A primeira página mostrou dez e a última mostrou cinco. Os vínculos autorizados com as vendas apareceram e a tela de 390 px não teve rolagem horizontal. A conferência retornou zero lojas e sessões de teste ativas.
- Lint, build com tipos, 1.757 testes Node e 249 arquivos SQL passaram no conjunto publicado.

## Ativação

- O commit `ae379df035db32fd285fbe8e6aa26ba4c5f6c081` e a tag `release-ae379df035db` apontam para a mesma versão no GitHub. A imagem `sha256:fc4a2752595c5a91c983cc56a454cdcf6bd7d939bfdf281122a2abbb26d4205c` foi ativada em homologação às 03h45 e em produção às 04h07 de Brasília. O pacote local tem SHA-256 `3197aa47cfd1c0d734919a7d1ab5adfd53a9e43ba22efbaafefbd8f311fb4246`.
- Os dois ambientes responderam com prontidão e retomaram as rotinas. O banco registrou a migration `202611280488` com hash conferido e 201 comprovantes em cada ambiente nesta publicação.
- O backup de homologação tem SHA-256 `27e9b2810bbcf3b481713010862f3fa43fc1d0bead7526e1fdce51e99dce2548`. O de produção tem SHA-256 `3e2e7613c47c708685cd47d8e3cd5995afa8498a0e36a2a261bf0d66f0acf408`.
- O arquivo de rollback tem SHA-256 `6de8beefebea6ae6588e9706d72b4ba117c1e7bac1b0610849526b1b475fcc44`. A carga do arquivo recuperou a imagem anterior para a tag de rollback.
- Vendas pagas completou 31 verificações de saúde antes da troca. Os painéis públicos retornaram HTTP 503 de manutenção e a API retornou HTTP 401 para acesso anônimo.
