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

## Validação com contas reais em produção (complemento, mesma imagem `18b52cd3`, sem novo deploy)

Fixtures novos e sintéticos (e-mails `.invalid`, contas criadas pela API de administração sem enviar e-mail, login pelo formulário normal): três unidades `QA189` com mensalidade zero e início de cobrança em 01/01/2099, seis contas (responsável A+B; mista = funcionária em A e responsável em B; funcionária só em A; duas funcionárias com primeira unidade B e vínculo em A; responsável de outro dono). Backup `pg_dumpall` prévio validado (`/root/crediario-backups/qa-units189-20261113/before-qa189-*.sql.gz`). Dados de negócio sintéticos só nessas unidades: 9 vendas (uma cancelada, uma do mês anterior), três antecipações concluídas e duas aguardando aprovação (nenhuma `pending`/`processing`, que o worker de repasses pegaria), sem parcelas, contratos, cobranças ou mensagens. Operações sob teste: interface com cookies reais e RPCs via `api.sejacredmais.com` com tokens de login normais (nenhum JWT forjado, nenhuma chave de serviço nas operações testadas). Aba em primeiro plano e espera de hidratação em todas as ações.

Resultado: **88 verificações aprovadas, 0 falhas finais** (81 de 84 na primeira passada; as três falhas eram suposições erradas do roteiro, não do produto: a lista de opções do filtro entra no texto da página, e o teste da aba antiga em B partia de uma conta que já tinha voltado para A. Foram refeitas, corretas, em uma segunda execução com 7/7).

| Cenário | Evidência |
|---|---|
| Resumo e filtros com dados reais | A: 4 vendas, R$ 773,45, 1 cancelada à parte, R$ 332,50 concluídas, R$ 285,00 a receber; B: 2 vendas, R$ 255,55, R$ 190,00 a receber; total 6 vendas R$ 1.029,00. Mês anterior: A 1 venda R$ 500,00 e 1 antecipação concluída R$ 475,00. Filtro por unidade e período na URL, campos restaurados, data inválida avisada, unidade de outro dono ignorada com aviso. RPC igual ao seed em centavos |
| Conta mista | Vê só B no resumo; pedir A pela URL não mostra A. Funcionária sem unidade administrada: "Acesso restrito". Outro dono: só C |
| Duas abas | Aba 1 em A e aba 2 em B (sessionStorage próprio); recarregar a aba 1 mantém A; equipes com os nomes e a contagem certos (B: 4 pessoas; 5 depois da concessão) |
| Conceder A em B pela interface | Só a funcionária de A aparece como candidata (sem estranhos nem administradores); sem marcar a confirmação nada é concedido; depois, vínculo único `store_staff`/vendedor, primeira unidade intacta, aviso e contagem na tela |
| Acesso da funcionária em B | Login real vê A e B; em B como vendedora: sem Recebimentos, sem equipe, abre nova solicitação, sem resumo |
| Alterar perfil | Responsável muda para caixa só em B: passa a abrir Recebimentos e deixa de abrir nova solicitação em B; em A continua vendedora |
| Revogar B | Remove só B; equipe volta a 4; aba antiga em B deixa de ser servida (a conta fica com uma unidade só e a resposta é A, nunca B); cookie forçado para B não dá acesso; A continua |
| Remover o primeiro vínculo | Funcionária com primeira unidade B: oferecida "Remover desta unidade"; depois, primeira unidade A com perfil caixa, conta ativa, sem vínculo B; login entra direto em A como caixa |
| Concorrência (RPCs reais) | 8 concessões simultâneas: 1 `ok` e 7 `already`; 8 revogações: 1 `ok` e 7 `already`; corrida de 12 chamadas concessão/revogação: todas `ok`/`already` e estado final igual à trilha de auditoria (concessões menos revogações = vínculo presente); 6 revogações da primeira unidade junto de edições de perfil: 1 `ok`, resto `already`, sem erro; 5 reconcessões: 1 `ok` |
| Idempotência e estado final | Repetições devolvem `already` sem mudar perfil nem duplicar; ao final o acesso a B é só dos dois responsáveis, as seis contas seguem ativas, uma primeira unidade por pessoa e a auditoria `store.unit_staff_granted/revoked/profile` registrada |
| Autorização (tokens reais) | Funcionária: 403 em conceder, revogar e listar candidatas; outro dono: `not_eligible`/403; unidade A na requisição não gerencia B; sem cabeçalho de unidade (A) não gerencia B; responsável só de B não concede equipe de A; autoconcessão, perfil `store_admin`, conceder sobre/revogar responsável, revogar a si mesmo: recusados; resumo: dono vê A e B, mista só B, funcionária 403, outro dono pedindo A 403, período invertido 400; anônimo sem execução |

Encerramento: três unidades desativadas, seis vínculos principais desativados, seis contas bloqueadas com senha rotacionada, antecipações abertas canceladas. Conferência: 0 taxas, 0 parcelas, 0 jobs de notificação, 0 antecipações abertas, 0 com identificador de transferência; as contagens de lojas, clientes, propostas, vendas, parcelas, antecipações, taxas, notificações, vínculos e usuários **fora** das unidades de teste ficaram idênticas antes e depois. O histórico de homologação foi preservado e os processos de navegador do teste foram encerrados. A aplicação seguiu `healthy`, 0 reinícios.

Limites desta validação: propostas aguardando análise ficaram em zero na produção (inseri-las poderia acionar a fila e os avisos dos operadores; a contagem é coberta pelo teste SQL do CI); o caso de aba antiga em B para conta com várias unidades restantes segue a regra já documentada (`/unidades`) e foi exercitado antes em `2026-11-13-auditoria-ux.md`; o resumo foi validado com dados sintéticos, não com o volume real de uma loja.

## Limites

- Operação financeira real (Asaas) não foi exercitada; os textos de antecipação vêm dos estados já gravados e nenhuma regra de cálculo, elegibilidade ou decisão mudou.
- Permissões individuais por unidade extra e remoção de um responsável por vínculo continuam com a CredMaisPay.
