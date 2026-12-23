# Release c731afb4172b

- **Commit e conteúdo:** SHA `c731afb4172b`, PR #190. Refatoração sem mudança de comportamento: telas `operador/saude` (sem o ramo morto `if (false)`) e `operador/consultas` divididas em carregador e seções.
- **Migration:** nenhuma.
- **Imagem:** `sha256:e76bbc9181c2f8b181858b0b2d4859db2870a6bce9844f11755eb115f5c24b0c`, incremental sobre `release-418e783bbc0c`, pacote montado na VPS de testes com `build-release.sh`.
- **Validação:** lint, tipos e 1885/1885 testes na VPS de testes; capturas antes/depois de `/operador/saude` e `/operador/consultas` idênticas. `verify-candidate.sh` aprovado.
- **Publicação:** produção em 23/12/2026 às 19:29 UTC, pelo agente. Admin, loja e site respondem HTTP 200; contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-c731afb4172b`.
