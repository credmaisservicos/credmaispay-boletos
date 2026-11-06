# Lembretes — organização e ações

**Objetivo:** iniciar a revisão módulo a módulo por Lembretes, corrigindo espaçamento, organização, botões e funcionamento.

**Referências:** captura do usuário (atalho e filtros colados), componentes atuais da plataforma e Web Interface Guidelines. Preservar cores e tema claro. Ação principal destacada; filtros com alvo mínimo de 44 px; cartões com conteúdo, prazo e ações separados. Formulários de criação/edição e confirmação destrutiva aparecem em áreas próprias, acionados por botões reais.

## Implementação

- [x] Reorganizar `/operador/tarefas`: barra de filtros e criação, resumo da lista, estados vazios/erro e cartões responsivos.
- [x] Melhorar `TaskQuickAdd` e criar cartão de lembrete com botões reais de concluir/reabrir, editar, excluir e abrir a solicitação vinculada. Preservar confirmação de exclusão e indicar envio em andamento.
- [x] Corrigir retornos de filtros, reativação de aviso ao reabrir e validação de datas na criação/edição. Preservar sessão, autoria e RLS; sem migrations.
- [x] Adicionar lembretes fictícios à prévia para inspecionar estados abertos, concluídos e textos longos, sem gravações reais.
- [x] Validar lint, tipos, build, interface desktop/mobile e revisão independente. Não criar nem executar suíte de testes.
- [ ] Publicar artefato do mesmo commit, com rollback e verificação de saúde.

## Limites

Este lote cobre Lembretes e seu atalho nas solicitações. Outros módulos terão revisão própria. Não altera regras de crédito, cores, autenticação ou permissões.
