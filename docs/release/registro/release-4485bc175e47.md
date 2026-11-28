# Publicação 63a0b0dc464e e 4485bc175e47 · 28/11/2026

## Conteúdo

- Integração do trabalho que estava fora do `main`: registros de homologação de `fix/concluir-repasses-488`, leitura auditada do contrato (`ac3855f5`) e correções da auditoria de 25/11 (loja, rua, suporte, portal expirado, repasses).
- O PDF do aceite só é removido após recusa explícita do RPC. Erros e exceções preservam o arquivo.
- Rotas de aceite recusam corpo nulo, lista ou campos que não sejam texto.
- Página `/rua/conta` com senha, duas etapas e saída dos outros aparelhos.
- Backup do trabalho local anterior: branch local `backup/local-20261128` e bundle em `C:\Users\lopes\backups-credmais\local-20261128.bundle`.

## Releases

| Release | Commit | Imagem | Migration |
| --- | --- | --- | --- |
| `63a0b0dc464e` | `63a0b0dc464eb15a8b4bbab51f47d93c3becdc95` | `sha256:13a455bc5afa5a813fb708cccb445e1cd7c7c90020b0114de7b5ae8a73fd9451` | `202611280509_audited_sale_contract_fields.sql` |
| `4485bc175e47` | `4485bc175e47dcc9b338f9b26bec306714709555` | `sha256:dcc3cad3ea41ae354c2e40f865a6501c379c51d86884533aa70fa351a49f7f82` | `202611280510_restrict_sale_contract_evidence.sql` |

As migrations de contrato receberam os números 509 e 510 porque o aplicador recusa versões anteriores à 508 registrada. A 510 foi para um release separado, depois da ativação da 509: a imagem anterior ainda lia o texto do contrato direto da tabela.

## Verificações

- Local: `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test` (1.793/1.793), `pnpm.cmd build` e suíte SQL no Postgres descartável (259/259, com a 510).
- Pacote incremental montado num checkout limpo do commit. O primeiro build da pasta principal incluiu arquivos ignorados de `public/crediario-digital/` e foi descartado.
- Revisão independente sem bloqueadores. Os achados da `/rua/conta` e das quebras de linha foram corrigidos antes da publicação.
- VPS: `verify-candidate.sh`, backup e registro de cada migration em `ops.applied_migrations`, ativação em staging e depois em produção, com cron pausado durante a migration.
- Produção às 19h50 UTC: `/api/ready` 200, login dos dois painéis 200, app `healthy` na revisão `4485bc175e47`, `body` sem leitura para `authenticated`.

## Rollback

`crediario-boletos:rollback-pre-63a0b0dc464e` e `crediario-boletos:rollback-pre-4485bc175e47`, com os backups `pre-*-20261128T1943*` e `pre-*-20261128T1949*` em `/opt/crediario-boletos/backups`. Voltar para antes da 63a0b0dc exige reverter também a 510, porque a imagem anterior lê o texto direto da tabela.

## Pendências

- A homologação autenticada completa (`deploy/run-tests.sh full`) não foi executada neste release.
- Branches antigos já incorporados ou substituídos continuam no checkout local, junto com os worktrees temporários.
