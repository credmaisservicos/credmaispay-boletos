# Release a5b93d2f3b86

- **Commit e conteúdo:** SHA `a5b93d2f3b86`, PR #208. Na análise em sequência, "Pedir o que a IA sugeriu" abre um aviso no centro da tela com o texto sugerido e os documentos que serão marcados; "Usar este pedido" só preenche a decisão, nada é enviado.
- **Migrations:** nenhuma.
- **Imagem:** `sha256:6068e3f76fae3f224c625eccee28870267c6c2e67a06d39f4bd130de5dbed54b`, incremental sobre `release-7bd7c6f2bf59`.
- **Validação:** lint sem erros, tipos e 1936/1936 testes na VPS de testes. `verify-candidate.sh` aprovado. Sem captura do aviso: os dados de demonstração não têm sugestão da IA.
- **Publicação:** produção em 24/12/2026 às 17:17 UTC, pelo agente. Admin, loja e site HTTP 200; cliente 308; contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-a5b93d2f3b86`.
