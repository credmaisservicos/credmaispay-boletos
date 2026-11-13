# Várias unidades — relatório da entrega (2026-11-13)

Regras e rollback: `docs/multiple-units.md`.

## Entregue

- Unidade ativa por requisição (`x-active-store`), conferida no servidor (`current_unit`) e no banco (`private.active_unit`, usada por `current_store_id`, `is_store_admin`, `store_can`). Papel, perfil e permissões por unidade.
- `/unidades` (escolha, situação e cobrança por unidade, pedidos), seletor no topo, `UnitGuard` por aba, pedido de nova unidade (`/unidades/nova`) e aprovação pelo operador sem login novo.
- Storage com acesso pela unidade do caminho; auditoria de todo vínculo; notificações da unidade também para quem tem vínculo.
- Removidos `switch_store` e `my_branches` (troca persistente).

## Evidências

- Node: `pnpm test` 469 aprovados (457 anteriores + 12 novos em `tests/multiple-units.test.mjs`: resolução de unidade, duas abas, escolha obrigatória, contrato da migration, ausência de troca persistente).
- SQL (CI, banco Supabase local isolado): todos os `tests/db/*.sql` passaram, inclusive `multiple-units.sql`: primeira unidade sem cabeçalho; cabeçalho B só vê B; escrita em A com requisição de B recusada; unidade de terceiro/inexistente = nenhum acesso; cabeçalho inválido = sem cabeçalho; funcionário de A não entra em B nem grava vínculo; vendedor em A e administrador em B; `unit_role`; `my_units` sem unidade alheia e sem cobrança para funcionário; pedido por administrador apenas, e-mail forçado ao do dono, documento forjado descartado, reenvio idempotente, documento pendente de outro dono recusado; aprovação cria loja, vínculo e auditoria, não cria login nem altera a primeira unidade, dupla aprovação recusada; `generate_monthly_fees` idempotente, sem taxa para unidade nova em período grátis, sem duplicar existentes; bloqueio só na unidade B; uma cópia de notificação por vínculo, sem duplicar o destinatário nativo.
- `pnpm lint` e `pnpm typecheck` limpos. Build: feito pelo CI (não compilado localmente).
- QA visual de `/unidades` e `/unidades/nova` em 320, 390, 768 e 1440 px (pré-visualização com dados fictícios, navegador embutido do Orca; aba e servidor temporário fechados). Navegação por teclado: controles nativos (botões, `details/summary` com Esc), não exercitada com leitor de tela.

## Limites reais

- Fluxo ponta a ponta com duas contas reais (login, MFA, duas abas no navegador) e Storage/Realtime com cabeçalho em produção **não** foram exercitados: não se criam cadastros nem cobranças reais para demonstração. A política de Storage não depende do cabeçalho; o Realtime pode atrasar eventos de unidades extras até o próximo refresh.
- Nenhuma cobrança, repasse, aceite ou mensagem real foi emitida. Homologação Asaas continua fora deste escopo.
- Equipe, push e e-mail por unidade: ver "Limites conhecidos" em `docs/multiple-units.md`.

## Revisão independente e correções

Uma revisão de segurança somente leitura do diff apontou, entre outros: (1) unidade que perde o acesso caindo na primeira em escritas; (2) upload de documentos e QR do celular quebrados em unidades extras; (3) reanálise de pedido de unidade criando loja sem dono; (4) documento igual do mesmo dono recusado após aprovação pela fila; (5) notificações não chegando a quem só tem vínculo; (6) edição de cadastro com CNPJ compartilhado; (7) CNPJ formatado escapando da checagem; (8) vínculo desatualizado da primeira unidade. Todos foram corrigidos e cobertos no teste SQL (itens 12b–12d e `unit_application_open`). Decisão de produto pendente: quem recebe o papel de responsável do operador também pode pedir unidades.

## Publicação (2026-11-13)

- Commit `76fbc3b19dfc589b1400781583fbe8b9172f2915` em `main`; imagem do CI desse commit (release draft, artefatos do Actions estavam sem cota), sha256 do pacote `d736bb140c50b3d7061300ed291fbd92af7bc5079e933ece86c4288bbbbd89fc` conferido na VPS; imagem `sha256:5e14ee788833…`.
- Antes: ensaio da migration em produção dentro de transação revertida (sem erro) e `pg_dumpall` verificado (`backups/before-units186-20261113T133425Z.sql.gz`). Migration `202611130186_multiple_units.sql` aplicada com `ON_ERROR_STOP` e transação única (3 lojas, nenhuma alterada, nenhum vínculo/cobrança criado).
- Imagem anterior preservada como `crediario-boletos:rollback-units-76fbc3b`; `docker compose up -d --no-build` (sem compilar na VPS); contêiner saudável.
- Conferência pós-publicação: `/entrar` das duas áreas 200; `/unidades` e `/loja` sem sessão redirecionam para `/entrar`; sem erros nos logs; com uma conta de loja real em transação revertida, `current_unit` devolve a única unidade (`store_admin`, 1 unidade), `my_units` lista a loja com a cobrança que já tinha (período grátis) e a lista de clientes continua visível. Nada foi criado em produção.
