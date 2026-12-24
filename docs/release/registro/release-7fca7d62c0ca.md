# Release `release-7fca7d62c0ca`

- **Commit:** `7fca7d62c0caebe2b4d8b81432d23855aa03fa68` (`main`).
- **Imagem:** `crediario-boletos:release-7fca7d62c0ca`, digest `sha256:f86d9102ed05bf5fe61330150f2e6202c62361ea5e5e0e2a2c6fda64e03dd226`.
- **Base:** `crediario-boletos:release-16f79beb33a0`, digest `sha256:4539fd1712d9bc3651385161668ad8cb218b9785612fe16be6e620459b7d9ab0`.
- **Pacote:** SHA-256 `d991e4db9f56f8beacbf07e104dda7470840af2b963f47a34f8914123cdf324c`.
- **Migrations:** nenhuma.

## Validação

- Lint: 0 erros e 1 aviso existente de `<img>` em `src/app/operador/whatsapp/page.tsx`.
- TypeScript e build: aprovados; build Next.js 16.4.6 gerou 334 rotas.
- Testes focados do proxy: 9/9. A suíte Node completa teve uma falha fora deste escopo: o teste `sql-function-files` identifica que `202612240572_finance_notification_retry_guard.sql` define `public.retry_notification_job` manualmente em vez de derivá-la do arquivo canônico. A mesma falha ocorre na revisão anterior de `main`.
- `verify-candidate.sh`: aprovado, incluindo assets, portal, prévias isoladas e autenticação.
- Preflight e checks pós-ativação: aprovados; OpenAPI 200 e acesso anônimo ao PostgREST 401.

## Produção

- Ativado em 24/12/2026 às 21:43:53 UTC (18:43:53, horário de Brasília). Container saudável após a troca.
- `credcompras.com`, `admin.credcompras.com`, `loja.credcompras.com`, `cliente.credcompras.com`, `adminboletos.sejacredmais.com` e `crediario.sejacredmais.com` responderam HTTP 200 com “Feliz Natal” e a data de retorno.
- API e rotinas continuam atendidas: OpenAPI 200; `/rest/v1/` anônimo 401; chamada cron sem credencial 401.
- Backup pré-ativação conferido em `/opt/crediario/backups/pre-7fca7d62c0ca-20261224T214322Z.sql.gz`.
- Rollback preservado em `crediario-boletos:rollback-pre-7fca7d62c0ca`; imagem anterior `sha256:4539fd1712d9bc3651385161668ad8cb218b9785612fe16be6e620459b7d9ab0`.
- O primeiro candidato foi revertido pelo check de login, que ainda esperava a tela normal. O check foi atualizado para reconhecer a página temporária; o segundo candidato passou e está ativo.
- A tela volta automaticamente ao fluxo normal em 28/12/2026 às 00:00, horário de Brasília.
