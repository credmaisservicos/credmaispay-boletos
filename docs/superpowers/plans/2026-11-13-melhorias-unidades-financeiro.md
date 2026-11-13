# Melhorias: unidades consolidadas, financeiro claro, equipe por unidade, cadastro rápido, estados

Base: `origin/main` = `dc5cfa4` (app publicado `e45cce2`). Migration nova: `202611130189_unit_overview_team.sql` (sem colisão; a última era `...188`). Sem dependência nova.

Regras que valem para tudo: o dono é `store_admin` em cada unidade; nenhuma autorização global; RLS e RPC revalidam; unidade ativa vem do cabeçalho; nenhuma regra de cálculo, elegibilidade ou decisão muda; nenhuma operação financeira real.

## 1. Visão consolidada (`/unidades/resumo`)

- Banco: `public.owner_units_summary(p_from date, p_to date, p_store uuid)` (SECURITY DEFINER, `search_path=''`, anônimo sem execução). Só unidades onde `auth.uid()` é `store_admin` ativo (primeira unidade em `user_memberships`, extras em `store_branch_access`), MFA ok e loja ativa. Sem unidade administrada → `42501`. `p_store` fora do conjunto → `42501`. Cada indicador é agregado em subconsulta própria por `store_id` (sem join entre `sales`, `applications` e `store_payouts`: sem duplicar soma) e soma `bigint` em centavos.
- Indicadores (definição exibida na tela): vendas concluídas (`sales.created_at` no período, não canceladas: quantidade e valor `sale_amount_cents`); vendas canceladas no período; propostas aguardando análise (`submitted`/`in_review`, situação de agora); antecipações a receber (`awaiting_approval`/`pending`/`processing`, agora: quantidade e valor); antecipações concluídas (`completed_at` no período); antecipações em revisão (`failed`, agora; só aparece se > 0).
- Período em `America/Sao_Paulo`, intervalo `[de 00:00, ate+1 00:00)`; padrão: mês corrente até hoje. Parâmetros `?unidade=&de=&ate=` na URL, validados em `src/lib/store/units-summary.mjs` (testado).
- Tela: `src/app/unidades/resumo/{page,loading}.tsx`, link em `/unidades`. Erro mostra aviso com "Tentar de novo" e mantém filtros; lista vazia explica; negado orienta.
- Aceite: soma exata em centavos com > 1000 vendas; funcionária em A / responsável em B vê só B; sem unidade administrada, negado; erro não vira zero.

## 2. Financeiro mais claro

- `src/lib/store/advance-progress.mjs`: função pura `advanceProgress({ sale, contract, payout, hasPayoutAccount })` → `{ situation, next, why, steps }` a partir de registros reais (venda, contrato aceito, entrada, status do `store_payouts`). Diferencia cobrança do cliente (parcelas) da antecipação da loja, sem saldo inventado ("previsto", nunca "disponível").
- `/loja/repasses`: cada antecipação mostra situação, valor, próximo passo e motivo da espera; concluída mostra a data do envio. Detalhe da solicitação/venda (`/loja/solicitacoes/[id]`): cartão compacto "Antecipação desta venda" com a linha do tempo. Texto fixo: parcelas do cliente não atrasam a antecipação.
- Aceite: testes cobrem sem entrada, sem contrato, entrada pendente, aguardando aprovação, liberada, processando, concluída, falha, cancelada.

## 3. Equipe por unidade

- Banco (mesma migration): `unit_team_candidates(p_store_id)`, `grant_unit_staff_access(p_user_id, p_store_id, p_profile)`, `set_unit_staff_profile(...)`, `revoke_unit_staff_access(p_user_id, p_store_id)`, `unit_staff_scope(p_store_id)`. Autorização em toda chamada: o ator é `store_admin` da unidade pedida (`private.unit_role`) **e** ela é a unidade da requisição. Alvo: já é `store_staff` ativo numa unidade que o ator administra (sem busca por e-mail); nunca operador/responsável, nunca o próprio ator. Concede só `store_staff` com perfil (gerente/vendedor/caixa). Repetição → `already`; revogação repetida → `already`. Trava a linha de `user_memberships` do alvo (`for update`) contra concorrência.
- Revogar B: se B é vínculo extra, apaga só o vínculo. Se B é a primeira unidade da pessoa e há outro vínculo, a primeira unidade passa (atômico) para o vínculo mais antigo, com o papel/perfil/permissões que a pessoa já tinha ali, e o vínculo de B some. Sem outra unidade → `only_unit` (a tela usa o "Desativar" já existente). `user_memberships.active` nunca muda.
- Auditoria: trigger existente (`store.unit_access_*`) + evento explícito por RPC.
- UI: `/loja/equipe` — bloco "Dar acesso a quem já é da equipe de outra unidade" (só se há candidatos), perfil editável e "Remover desta unidade" com consequências para quem chega por vínculo.

## 4. Cadastro de unidade mais rápido

- `unidades/nova` lê `responsible_name` e `responsible_cpf` da unidade atual (já administrada) e passa `prefill` ao formulário; e-mail continua sendo o da conta (somente leitura). Endereço, CNPJ, telefone, Pix e termos nunca são copiados. Rascunho e valores digitados vencem o preenchimento; falha na leitura avisa e deixa preencher à mão. Aviso "Conferir" nos campos preenchidos.

## 5. Estados

- Reutilizar `RetryButton`, `ErrorNote`, `EmptyGuide`, `PendingSubmit`, `StoreToast` e `loading.tsx` nas telas tocadas (resumo, equipe, repasses, nova unidade). Sem varredura global.

## Validação e entrega

1. `pnpm.cmd lint`, `typecheck`, `test`, `build` (local leve; o build final é do CI).
2. `tests/db/unit-overview-team.sql` (CI, banco isolado): >1000 vendas, períodos, cancelamentos, papéis mistos, concessão/revogação, primeira unidade, idempotência, negações.
3. Testes Node: período, agregação de exibição, avanço financeiro, prefill/rascunho, regressões de segurança de fonte.
4. Revisão independente do diff; QA na demonstração (sem Supabase) em claro/escuro e 320/390/768/1440; teclado e foco.
5. Integrar `origin/main`, push, CI (SQL + app + imagem), `pg_dumpall`, migration com `ON_ERROR_STOP --single-transaction`, artefato do mesmo commit, rollback, saúde dos dois hosts.
