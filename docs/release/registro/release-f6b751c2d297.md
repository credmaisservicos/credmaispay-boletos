# Release f6b751c2d297

- **Commit e conteúdo:** SHA `f6b751c2d297`, PRs #210 e #211.
  - Aguardando aceite: lembrete bloqueado mostra o motivo (limite de 3, menos de 1 hora, envio em andamento) no lugar do botão; "Lembretes enviados: X de 3"; coluna Contrato com o valor da venda; menu "Mais" não é mais cortado pelo painel (regra global em `erp.css`).
  - Consulta de birô: catálogo em lista por grupo com preço à direita, pacotes rotulados e resumo fixo ao lado a partir de 1100 px.
- **Migrations:** nenhuma.
- **Imagem:** `sha256:458f67bbed090698eb18ae5f8a222414b0cbbfb5f81513eb5e9101cf087ec55c`, incremental sobre `release-a5b93d2f3b86`.
- **Validação:** lint sem erros, tipos e 1936/1936 testes na VPS de testes para cada PR. `verify-candidate.sh` aprovado. Sem captura do formulário de consulta: a demonstração não o exibe.
- **Publicação:** produção em 24/12/2026 às 17:43 UTC, pelo agente. Admin, loja e site HTTP 200; cliente 308; contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-f6b751c2d297`.
