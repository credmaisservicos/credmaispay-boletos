# Release 4bb6e90fb3f4

- **Commit e conteúdo:** SHA `4bb6e90fb3f4`, PRs #192 e #193.
  - Telas do operador com uma só família de componentes (`Admin*`); removidos `Proto*`, `Rede*` e `Settings*` paralelos, 6 corpos antigos comentados e o renderizador antigo da tabela de cobrança.
  - Tesouraria com um único cabeçalho.
  - Índice das funções SQL (`docs/arquitetura/funcoes-sql.md`) e registro do firewall das portas administrativas.
- **Migration:** nenhuma.
- **Imagem:** `sha256:fde182124d103e76ceb244cceb2d57e89a341f446084dbca1e0a22e8a1334cd8`, incremental sobre `release-c731afb4172b`, pacote montado na VPS de testes com `build-release.sh`.
- **Validação:** lint, tipos e 1885/1885 testes na VPS de testes. 64 telas do operador capturadas antes e depois: 25 idênticas, as demais com espaçamento de cabeçalho e métricas no padrão `Admin*` (revisadas por amostragem). `verify-candidate.sh` aprovado.
- **Publicação:** produção em 23/12/2026 às 21:13 UTC, pelo agente. Admin, loja e site respondem HTTP 200; contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-4bb6e90fb3f4`.
