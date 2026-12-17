# Release `cf269edf12db`

## Identificação

- Tag: `release-cf269edf12db`
- Commit: `cf269edf12dbb3589a270f0c50062b3c3a843187` (PR #86)
- Imagem: `crediario-boletos:release-cf269edf12db`
- Imagem base: `crediario-boletos:release-1bc0c7b578fb` (`sha256:db2f225ee9523353ef8b279f4b319d84e91c0ed9f1f073f2136cbf6bea588cba`)
- Imagem publicada: `sha256:f0a08d656c0d493d8dfd24a590ce2dadf0d16d8ca998a109e3756c9c1637721d`
- SHA-256 do pacote: `fb58e72eb9172141006e6c71d83d1042ec58a270ab2987b88f9548fa4b520c5d`
- `BUILD_ID`: `NWj3q7lnuoaA7lnW3MVCK`
- Migrations: nenhuma.

## Validação

- ESLint focado, typecheck e `git diff --check`: aprovados.
- Build de produção: concluído; 329 rotas geradas.
- Pacote conferido por SHA-256.
- Candidato isolado: páginas públicas, login, CSS e prévias dos painéis responderam conforme esperado.
- Preflight da produção: hosts novos e antigos, portal do cliente, site, OpenAPI e rejeição de acesso anônimo à API aprovados.
- Backup completo: `/opt/crediario/backups/snapshot-20261217_001513`; restauração de teste e checksums aprovados. Backup adicional da ativação: `/opt/crediario/backups/pre-cf269edf12db-20261217T001549Z.sql.gz`, SHA-256 conferido.
- A etiqueta `crediario-boletos:latest` estava ausente; foi restaurada para a imagem ativa comprovada antes do preflight, sem reiniciar o serviço.

## Produção

- Ativado em 2026-12-17 00:16 UTC (21:16 de 16/12 em Brasília).
- App saudável; `/api/ready` retornou `{"ready":true}` e `BUILD_ID` corresponde ao manifesto.
- Hosts novos e aliases antigos, portal, site, OpenAPI e endpoint Supabase anônimo conferidos após a ativação.
- Rotinas pausadas às 00:15:45 UTC e retomadas às 00:16:16 UTC.
- Rollback: `crediario-boletos:rollback-pre-cf269edf12db`, baseado na imagem anterior verificada.

## Pendências

- A sessão autenticada do operador expirou durante a conferência final da tela; os lançamentos existentes não foram editados por SQL. A revisão dos valores autorizados depende de retomar a sessão autenticada e salvar pelo painel.
- A observação operacional de 30 minutos segue após a ativação.
