# Release 7bd7c6f2bf59

- **Commit e conteúdo:** SHA `7bd7c6f2bf59`, PR #206. Barra de decisão da análise em sequência, estados "Pedir info" e "Recusar": documentos a reenviar em lista sob as opções, mensagem maior com "Mensagens prontas" rotuladas e ações à direita sem sobrepor "Próxima ficha".
- **Migrations:** nenhuma.
- **Imagem:** `sha256:7540d0076c058da7b30597171c6d57a534f2da416fb20bcd0ffd3d06a033e63d`, incremental sobre `release-983e570f4d7c`.
- **Validação:** lint sem erros, tipos e 1936/1936 testes na VPS de testes; capturas 1366 e 1920 nos estados pedir info e aprovar. `verify-candidate.sh` aprovado.
- **Publicação:** produção em 24/12/2026 às 16:39 UTC, pelo agente. Admin, loja e site HTTP 200; cliente 308; contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-7bd7c6f2bf59`.
