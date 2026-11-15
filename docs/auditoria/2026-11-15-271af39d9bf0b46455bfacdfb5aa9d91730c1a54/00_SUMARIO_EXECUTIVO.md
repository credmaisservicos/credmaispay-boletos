# Sumário executivo — Auditoria Etapa A

## Resultado

Auditoria somente leitura do commit `271af39d9bf0b46455bfacdfb5aa9d91730c1a54`, na branch `main`, em 2026-11-15. Não houve alteração de código, migration, configuração, banco, produção ou dependências.

Foram encontrados 13 achados: 5 P1, 7 P2 e 1 P3. Não há P0 confirmado. A publicação deve permanecer bloqueada até tratar os P1 e executar a reauditoria operacional.

Principais riscos:

- políticas de Storage podem permitir leitura/exclusão direta de objeto já registrado quando o usuário alterna entre unidades;
- políticas de `customers` permitem escrita direta sem exigir as capacidades da equipe;
- reenvio de proposta, chargeback e recebimento duplicado têm lacunas no controle financeiro/operacional;
- cron de IA pode deixar propostas fora da fila por limites aplicados antes do filtro;
- emissão de boleto pode ocultar falha de consulta e continuar retornando sucesso;
- pipeline CI concede `contents: write` a jobs de build/teste.

## Evidência operacional

- `pnpm.cmd lint`: passou.
- `pnpm.cmd typecheck`: passou; geração de tipos de rotas concluída.
- 6 arquivos selecionados com `--experimental-test-isolation=none`: 63 testes passaram, 0 falharam.
- `pnpm.cmd test`: bloqueado antes da execução por `spawn EPERM` no runner de processos do Windows; 75/75 arquivos falharam no bootstrap, sem asserções executadas.
- `pnpm.cmd build`: bloqueado pelo download de `Manrope` em `fonts.googleapis.com`; não foi erro de TypeScript/lint.
- `pnpm.cmd dev`: bloqueado por `spawn EPERM` antes de abrir servidor; não houve navegação de navegador.
- testes SQL, RLS real, Storage real, E2E, Asaas real, visão real e concorrência PostgreSQL: não executados.

## Arquitetura auditada

Monólito Next.js 16.4.3 / React 19.3 / TypeScript / Tailwind 4, Supabase/Postgres com RLS e funções transacionais, serviço Python de visão, Asaas como provedor financeiro, e GitHub Actions para imagem/artefato. O inventário encontrou 207 páginas, 75 route handlers, 179 migrations e 31 testes SQL.

## Próximo passo

Entregar `08_HANDOFF_CLAUDE.md` junto com este diretório ao agente de implementação. Corrigir primeiro A-01 a A-05, preservar as decisões humanas de crédito, adicionar testes de regressão SQL/integração e só então executar a reauditoria descrita em `09_CHECKLIST_REAUDITORIA.md`.
