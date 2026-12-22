# Release 7f54d61a62a6

- **Commit e conteúdo:** SHA `7f54d61a62a6`, PRs #180, #181 e #182. Refatoração sem mudança de comportamento.
  - Scripts `deploy/sandbox/remote-check.sh` e `deploy/sandbox/build-release.sh` no repositório.
  - 35 telas do operador formatadas (antes escritas em linhas gigantes).
  - Removidas as regras de 1.025 classes CSS que nenhum arquivo usa (cerca de 300 KB em 76 folhas).
- **Migration:** nenhuma.
- **Imagem:** `sha256:b83a76d4d88727a98d01891f81bfaf3e87ced2a8113728ca38673f33d3212e5d`, incremental sobre `release-46e1c88312aa`, pacote montado na VPS de testes com `build-release.sh`.
- **Validação:** lint, tipos e 1880/1880 testes na VPS de testes. 106 telas do operador e da loja capturadas antes e depois e comparadas pixel a pixel: 80 idênticas, as demais só com dados da demonstração que dependem do relógio. `verify-candidate.sh` aprovado.
- **Publicação:** produção em 22/12/2026 às 21:24 UTC, pelo agente. Admin, loja e site respondem HTTP 200.
- **Rollback:** `crediario-boletos:rollback-pre-7f54d61a62a6`.
