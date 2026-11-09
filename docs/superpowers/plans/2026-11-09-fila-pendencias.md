# Fila de pendências do operador

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans para executar este plano.

**Goal:** Organizar lembretes existentes por responsável, prazo e prioridade, com atribuição explícita e isolamento pessoal preservado.

**Architecture:** Ampliar `operator_tasks` com responsável opcional, prioridade e versão. A nova página `/operador/pendencias` consulta uma RPC paginada; RPCs de gravação verificam sessão, autoria, operador ativo e versão. Lembretes antigos permanecem privados; atribuir compartilha somente aquela tarefa com o destinatário. Criador gerencia os campos; destinatário pode concluir ou reabrir. Nenhuma decisão de crédito ou operação financeira é executada.

**Tech Stack:** Next.js 16.4, React 19, TypeScript e PostgreSQL/Supabase existentes.

**Spec:** Pedido nesta conversa: fila do operador com responsável, prazo e prioridade. Produto e limites em `PRODUCT.md` e `AGENTS.md`.

## Global Constraints

- Sem WSL, containers locais, emuladores, dependências novas ou builds locais/VPS.
- RLS em toda leitura direta; RPCs com sessão nativa e `search_path` vazio.
- Dados de QA anteriores permanecem intactos: exclusão aguardando autorização específica.
- Deploy automático autorizado, artefato do mesmo commit, backup antes da migration e rollback.

## Review Focus

- Um operador alheio não pode consultar ou modificar lembretes privados, inclusive adivinhando UUID.
- Loja, operador inativo e sessão anônima não acessam a fila nem recebem atribuição.
- Duas edições simultâneas não sobrescrevem alterações silenciosamente.
- Vencimento e filtro de hoje usam Brasília; prioridade não muda a data do aviso.
- Tarefas antigas e concluídas continuam acessíveis sem corte de 300 registros.

## Referências e decisões

- Refero indisponível (`NO_SUBSCRIPTION`); referências locais: Lembretes, Atendimento e Pós-venda.
- Reutilizar `page-content`, `detail-card`, `search-form`, `form-field`, `PendingSubmit` e `ListPagination`. Sem nova direção visual.
- Ajuste pedido após a publicação: preservar o seletor nativo, reservar espaço para a seta nos formulários e usar filtros em coluna única no celular. Encurtar os rótulos de participação, sem mudar valores ou permissões. Referência: imagem enviada pelo usuário com texto encostando na seta.
- Execução direta nesta sessão; preservar alterações locais anteriores e não criar outra cópia pesada do projeto.

### Task 1: Contrato e banco

**Files:** `supabase/migrations/202611090136_operator_task_queue.sql`, `tests/db/operator-task-queue.sql`.

- [x] Escrever fixture transacional: privacidade, atribuição, conclusão, sessão, concorrência e paginação >300.
- [x] Executar RED antes da migration; implementar colunas, políticas, guardas, RPCs e aviso ao responsável.
- [x] Executar GREEN com migration e fixture em transação revertida, após backup.

### Task 2: Fluxo completo

**Files:** `src/app/operador/pendencias/page.tsx`, `src/app/actions/operator-task-queue.ts`, `src/lib/operator/task-queue.mjs`, `tests/operator-task-queue.test.mjs`, menus e contagens existentes.

- [x] Testar primeiro normalização dos filtros e contratos de formulário.
- [x] Implementar criação, edição por autor e conclusão/reabertura por autor ou destinatário, com retorno seguro e versão.
- [x] Integrar menu, lembretes e caixa de entrada; manter filtros e erros legíveis.

### Task 3: Validar e publicar

- [ ] Testes completos, lint, tipos e revisão independente; build no CI.
- [ ] Sincronizar Git, publicar commit próprio, aplicar migration após backup e subir artefato exato com rollback.
- [ ] Conferir saúde, HTTP e RLS; registrar limites e resultado sem expor credenciais.
