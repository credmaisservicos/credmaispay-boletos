# Release cffca7988702

- **Commit e conteúdo:** SHA `cffca7988702`, PR #161: tela de Configurações no painel novo.
  - Página inicial sem a lista lateral repetida.
  - Busca com um campo só.
  - Abas do topo só nas próprias páginas das abas.
- **Imagem:** `sha256:060cc39a59c2059213dd701fdd991e8c2b0b7ab7e2dcd6b885dcdd3835a81da0`, incremental sobre `release-31a297d50433`, montada com BuildKit. Sem migrations.
- **Validação:**
  - lint sem erros, tipos e testes (1870/1870);
  - capturas da página inicial e de Taxas;
  - contêiner isolado e `activate.sh --check` aprovados.
- **Publicação:** produção em 22/12/2026 às 07:35 UTC, pelo agente. Contêiner saudável e hosts públicos respondendo.
- **Rollback:** `crediario-boletos:rollback-pre-cffca7988702`.
