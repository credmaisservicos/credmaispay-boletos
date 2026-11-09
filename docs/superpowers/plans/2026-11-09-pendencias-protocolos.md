# Pendências vinculadas a protocolos

> **For agentic workers:** Use superpowers:executing-plans para executar e requesting-code-review antes de publicar.

**Goal:** Criar e editar tarefas vinculadas a atendimento ou pós-venda e navegar entre tarefa e protocolo.

**Architecture:** Duas FKs opcionais em operator_tasks, mutuamente exclusivas. Trigger valida o protocolo e deriva compra/solicitação; uma RPC nova reutiliza o salvamento com versão. Consulta compartilhada preserva a API da fila e oferece filtro exato por protocolo. Atendimento ganha foco independente da página; pós-venda já o possui.

**Tech Stack:** Next.js16.4, React19 e Supabase/PostgreSQL existentes.

**Spec:** Pedido autorizado nesta conversa: vincular pendências aos protocolos do operador.

## Global Constraints

- Preservar RLS autor/responsável, versão concorrente e APIs antigas; nenhum caso ou valor muda ao concluir tarefa.
- Sem copiar nome, CPF, mensagem ou nota para o título sugerido; usar apenas tipo/código do protocolo.
- Sem WSL, Docker local, VM, emuladores ou build local/VPS. CI e deploy com backup, artefato exato e rollback.
- QA antigo aguarda autorização de exclusão e permanece intacto.

## Review Focus

- Operador alheio não vê tarefas privadas do mesmo protocolo; loja/inativo/anônimo não acessam a nova RPC.
- UUID desconhecido, tipo inválido ou tentativa de dois vínculos falham sem criar tarefa parcial.
- Alterar protocolo atualiza a compra derivada; remover vínculo não deixa compra incoerente.
- Atendimento antigo abre fora da página/filtro; total e paginação continuam referentes à lista filtrada.
- Fechar tarefa não encerra caso; salvamento antigo preserva vínculo e edição velha falha.

## Referência visual

Manter formulários e seletores nativos, detail-card, PendingSubmit e paginação já publicados. Sem nova direção visual.

### Task 1: Contrato e banco

- [x] Testes RED/GREEN de protocolo, privacidade, versão, filtro e ausência de mudanças financeiras em rollback.
- [x] Migration141: FKs, guardas, RPC de salvamento e filtro sem quebrar fila antiga.

### Task 2: Navegação e interface

- [ ] Formulário da fila cria/edita/remove vínculo; protocolos oferecem atalhos e mostram seu código completo.
- [x] Foco autorizado de atendimento fora da página, com mensagem e contagem preservada.

### Task 3: Entrega

- [ ] Testes completos, lint, tipos, revisão e CI.
- [ ] Backup, migration do commit, deploy com rollback, saúde e QA web; fechar abas.
