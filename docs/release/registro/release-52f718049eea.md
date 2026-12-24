# Release 52f718049eea

- **Commit e conteúdo:** SHA `52f718049eea`, PR #201. Análise em sequência: colunas laterais crescem com a tela (`clamp`), campos da decisão alinhados, "Consultar CPF" sem quebra, aviso de atribuição só para ficha sem responsável, "Parecer completo (N)". Teste do financeiro passou a enviar as props da página (falhava na main desde #199; sem efeito em produção).
- **Migrations:** nenhuma.
- **Imagem:** `sha256:5ce036a8643257ae6530769f5f101af94b19a73fa163467567191929595d7297`, incremental sobre `release-941927cf28a4`.
- **Validação:** na VPS de testes, lint sem erros, tipos, testes (finance-workspaces 6/6 após o ajuste), capturas da análise em 1366 e 1920 px sem rolagem horizontal. `verify-candidate.sh` aprovado.
- **Publicação:** produção em 24/12/2026 às 15:21 UTC, pelo agente. Admin, loja e site HTTP 200; contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-52f718049eea`.
