# Release 673e8aada9a0

- **Commit e conteúdo:** SHA `673e8aada9a0`, PRs #184 e #185. Refatoração sem mudança de comportamento.
  - Testes: helpers `readSource`/`routeSource` e `loadTsTree` (`tests/_source.mjs`, `tests/_ts-module.mjs`).
  - Telas `solicitacoes/[id]`, `lojas/[id]`, `caixa` e `analise` do operador divididas em carregador `*-view.tsx` e componentes por aba.
  - Ações de administração de loja movidas de `actions/applications.ts` para `actions/stores.ts`.
  - `previewRpc` dividido em grupos em `src/lib/preview/rpc/`; `application-form.tsx` formatado.
- **Migration:** nenhuma.
- **Imagem:** `sha256:1d428042693c749f12f72b61ffcd1beeeaa91c4be903f371367131114d4f0f4c`, incremental sobre `release-7f54d61a62a6`, pacote montado na VPS de testes com `build-release.sh`.
- **Validação:** lint, tipos e 1882/1882 testes na VPS de testes. 58 capturas das quatro telas (todas as abas) antes e depois iguais, exceto horários da demonstração. `previewRpc` antigo e novo comparados em 7002 chamadas sem diferença. `verify-candidate.sh` aprovado.
- **Publicação:** produção em 23/12/2026 às 17:31 UTC, pelo agente. Admin, loja e site respondem HTTP 200; contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-673e8aada9a0`.
