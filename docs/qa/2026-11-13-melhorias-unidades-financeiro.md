# Melhorias de unidades e financeiro (13/11/2026): cinco entregas

Base: `origin/main` = `dc5cfa4` (app publicado `e45cce2`). Plano: `docs/superpowers/plans/2026-11-13-melhorias-unidades-financeiro.md`. Migration nova: `202611130189_unit_overview_team.sql` (aditiva: seis funções públicas, três auxiliares privadas, dois índices; nenhuma política de tabela alterada).

| # | Entrega | Onde | Prova |
|---|---------|------|-------|
| 1 | Visão consolidada das unidades | `/unidades/resumo` (link em Minhas unidades), RPC `owner_units_summary` | `tests/db/unit-overview-team.sql` (1206 vendas em A, cancelamentos, bordas de 01/11 e 01/12 em Brasília, soma exata em centavos, conta mista vê só B, funcionária e outro dono recusados, anônimo sem execução); `tests/unit-overview-team.test.mjs` (período, URL, totais) |
| 2 | Financeiro mais claro | `/loja/repasses` (próximo passo e motivo por antecipação; nota de que parcelas não atrasam; valores "previstos", nunca saldo) e cartão "Antecipação desta venda" em `/loja/solicitacoes/[id]` | `advance-progress.mjs` testado em todos os estados (sem venda, sem contrato, aceite pendente, entrada pendente, aprovação, sem conta de recebimento, liberada, enviando, concluída, revisão, cancelada) |
| 3 | Equipe por unidade | `/loja/equipe`: "Dar acesso a quem já é de outra unidade", "Perfil nesta unidade", "Remover desta unidade"; RPCs `grant/set/revoke_unit_*` | SQL: concessão, repetição (`already`), nunca responsável/operador/si mesmo, unidade da requisição, revogação só de B (A e conta ativa preservadas), primeira unidade movida atomicamente, `only_unit`, auditoria |
| 4 | Cadastro de unidade mais rápido | `/unidades/nova`: nome e CPF do responsável como sugestão com aviso; e-mail da conta; nada mais é copiado; termos nunca marcados | Teste de código: rascunho e digitado vencem a sugestão; falha ao buscar avisa e deixa preencher |
| 5 | Estados | `loading.tsx` em `/unidades` e `/unidades/resumo`; erro com "Tentar de novo" mantendo filtros; confirmações com consequências; `PendingSubmit` nas ações | Navegador (demonstração) |

## Decisões

- Concessão exige que a pessoa já seja funcionária (`store_staff`) de outra unidade que o ator administra; a lista vem do banco, sem busca por e-mail.
- Remover da primeira unidade da pessoa: a primeira unidade passa para o vínculo mais antigo com o papel/perfil/permissões que ela já tinha ali. Sem outra unidade, `only_unit` e a tela mantém "Desativar" (que agora avisa quando bloqueia a conta inteira).
- Permissões individuais (quadro) seguem só para a primeira unidade; vinculados seguem o perfil da unidade.
- Resumo: vendas pela data da venda; propostas e antecipações a receber são "agora"; concluídas pela data de conclusão.

## Verificações

- `pnpm lint`, `pnpm typecheck`, `pnpm test` (494 testes Node) aprovados localmente.
- CI da `main` (`43465457664`): SQL isolado (inclui `unit-overview-team.sql` e todos os anteriores), lint, tipos, testes e build aprovados.
- `tests/e2e/39-unidades-financeiro.mjs` (Edge headless na demonstração, aba em primeiro plano, servidor encerrado depois): resumo, filtros na URL, período inválido, unidade fora do escopo, equipe (seção, perfil, remoção, confirmação e Escape), recebimentos e nova unidade; claro e escuro em 320/390/768/1440 sem rolagem horizontal; contraste e alvos do resumo sem falhas; sem erro de JavaScript.
- Captura de tela comparada com Minhas unidades e Equipe: mesma marca, tipografia, cartões e hierarquia.

## Publicação

Commit `5c376dc36212967e0ab773b175f62455515f1366`. Artefato do mesmo commit (release rascunho: cota de artefatos do GitHub estourada; SHA-256 `a62ed5f6…dcb935`, igual ao digest do GitHub e conferido na VPS). Backup `pg_dumpall` prévio validado (`/root/crediario-backups/before-unitteam189-20261113165100.sql.gz`, gzip íntegro e marcador de conclusão). Migration aplicada com `psql -v ON_ERROR_STOP=1 --single-transaction` como `postgres` (funções `SECURITY DEFINER`, anônimo sem execução, `authenticated` só nas públicas). Rollback de imagem: `crediario-boletos:rollback-unitteam189-e45cce2`. Aplicação `healthy`, 0 reinícios, imagem em execução igual à do artefato (`sha256:18b52cd3…`); `crediario` e `adminboletos` respondem 200; smoke pós-deploy 38/38. Sem build na VPS.

## Limites

- Não exercitado com contas reais: duas abas em unidades diferentes, conceder/remover vínculos em produção, e o resumo com dados reais (o banco foi validado por SQL no CI e a interface na demonstração). Nenhuma conta, unidade ou cobrança de teste foi criada em produção.
- Concorrência de duas concessões/revogações simultâneas depende da trava `for update`; não foi exercitada em paralelo.
- Operação financeira real (Asaas) não foi exercitada; os textos de antecipação vêm dos estados já gravados e nenhuma regra de cálculo, elegibilidade ou decisão mudou.
- Permissões individuais por unidade extra e remoção de um responsável por vínculo continuam com a CredMaisPay.
