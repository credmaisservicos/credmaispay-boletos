# Release 46e1c88312aa

- **Commit e conteúdo:** SHA `46e1c88312aa`, PR #179. Tela de análise de crédito redesenhada.
  - Coluna da esquerda com o resumo primeiro; sinais, capacidade, nota interna e histórico do CPF recolhidos com contagem.
  - Documentos em abas numa linha, com status e marca de conferido, PDF exibido na própria tela, zoom e rotação.
  - Decisão em uma linha (Aprovar, Pedir info, Recusar), só com os campos necessários e o checklist dentro do cartão.
  - Permissões, máscara de CPF, auditoria, desfazer e atalhos sem mudança.
- **Migration:** nenhuma.
- **Imagem:** `sha256:06ba92728fdaa152088e6bd7efc8f6b6077ae93e11f585bfabf619d43859943b`, incremental sobre `release-ff32dcdadf46`, pacote montado na VPS de testes.
- **Validação:** tipos OK e 1880/1880 testes na VPS de testes; conferência visual na prévia do sandbox; `verify-candidate.sh` aprovado.
- **Publicação:** produção em 22/12/2026 às 20:04 UTC, pelo agente. Admin e loja respondem HTTP 200.
- **Rollback:** `crediario-boletos:rollback-pre-46e1c88312aa`.
