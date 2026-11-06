# Equipe, notificações, suporte e perfil — 30 melhorias

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Execução contínua já autorizada pelo usuário.

**Goal:** Completar a próxima rodada do painel da loja com controles claros, recuperação de falhas e listas leves.
**Architecture:** Reutilizar componentes de paginação, confirmação e envio pendente. Consultas de notificações paginadas no servidor; equipe filtrada com dados já disponíveis. Componentes compartilhados preservam operador e isolamento por RLS.
**Tech Stack:** Next.js 16.4, React 19, TypeScript, Supabase, CSS existente.
**Spec:** Pedidos do usuário nesta conversa: próximas 30 melhorias, organização, espaçamento, botões, funções, cores mantidas e deploy automático; PRODUCT.md e AGENTS.md.

## Global Constraints

- Preservar paleta, autenticação e regras de acesso existentes.
- Sem migrations, dependências novas ou operações financeiras reais.
- Não adicionar nem executar testes; orientação do desenvolvedor. Validar por lint, tipos, build e inspeção visual sem mutações reais.
- Publicar artefato do mesmo commit com rollback e saúde confirmada.

## Review Focus

- RPC de acesso indisponível não pode derrubar equipe nem inventar último acesso.
- Falha ao ler visibilidade não pode permitir sobrescrever configuração desconhecida.
- Paginação inválida deve recuperar resultados sem consulta ilimitada.
- Seleção de notificações deve alcançar apenas registros exibidos e preservar filtro/página nas ações.
- Suporte continua acessível para loja bloqueada; operador mantém seus filtros.

## Task 1 — Equipe (10)

Files: src/app/loja/equipe/page.tsx; src/styles/store-lists.css.
Interfaces: requireStore; storeListPage; STAFF_PROFILES; PendingSubmit; ConfirmAction; ListPagination.

- [x] 1. Tratar separadamente falhas de equipe e dados de acesso, com nova tentativa.
- [x] 2. Mostrar acesso desconhecido sem acessar objeto ausente.
- [x] 3. Desabilitar alteração de visibilidade se a configuração não carregou.
- [x] 4. Buscar pessoa por nome ou e-mail.
- [x] 5. Filtrar ativos, inativos e convites pendentes.
- [x] 6. Mostrar totais por situação, sem confundir resultado filtrado com toda equipe.
- [x] 7. Paginar 20 pessoas com página limitada e filtros preservados.
- [x] 8. Agrupar edição de nome e perfil em controles recolhíveis com labels únicos.
- [x] 9. Dar feedback pendente em convite, reenvio, nome, perfil, reativação e visibilidade.
- [x] 10. Organizar cards responsivos, atalhos de convite/permissões e vazio com limpar filtros.

## Task 2 — Notificações (8)

Files: src/components/notification-list.tsx; src/app/{loja,operador}/notificacoes/page.tsx; src/app/actions/personal-organization.ts; src/styles/store-lists.css.
Interfaces: NotificationList recebe page?: string; ListPagination; manageNotifications preserva pagina/filtro validados; rotas chamadoras propagam pagina.

- [x] 11. Substituir limite fixo 200 por paginação no banco, 50 por página e contagem exata.
- [x] 12. Recuperar página fora da faixa e ordenar também por id.
- [x] 13. Contar não lidas ativas separadamente do filtro e da página.
- [x] 14. Distinguir falhas/vazios de Ativas, Não lidas e Arquivadas, com recuperação.
- [x] 15. Mostrar faixa de registros e nome correto da pasta.
- [x] 16. Preservar pasta/página nas ações de seleção e individuais.
- [x] 17. Agrupar ações em lote em menu e adicionar feedback pendente; explicitar alcance de marcar todas.
- [x] 18. Separar seleção, texto e botões em cards mobile com alvos de toque adequados.

## Task 3 — Suporte (8)

Files: src/components/support.tsx; src/styles/store-lists.css.
Interfaces: SupportInbox/SupportThread existentes; storeListPage; ListPagination; ConfirmAction.

- [x] 19. Limitar e recuperar página fora da faixa na caixa de entrada.
- [x] 20. Exibir labels de busca apropriados à loja/operador e limpar busca preservando contexto.
- [x] 21. Mostrar intervalo dos chamados e erro com nova tentativa.
- [x] 22. Atalho Novo chamado no topo e navegação entre lista e formulário.
- [x] 23. Abrir solicitação vinculada diretamente no card do chamado.
- [x] 24. Recuperar paginação fora da faixa das mensagens, inclusive PGRST103.
- [x] 25. Conversa com recuperação de erro/vazio e atalhos responder/últimas mensagens.
- [x] 26. Confirmar encerramento antes de enviar e organizar conversa/formulários no celular.

## Task 4 — Dados da loja (4)

Files: src/app/loja/perfil/{page,profile-form}.tsx; src/styles/store-lists.css.
Interfaces: StoreProfileForm e saveStoreWhatsapp existentes.

- [x] 27. Substituir tela vazia em falha cadastral por erro com nova tentativa.
- [x] 28. Navegação por WhatsApp, identificação e endereço com âncoras.
- [x] 29. WhatsApp com label visível, limites e envio pendente.
- [x] 30. Formulário com autocomplete adequado, dica de campos opcionais e proteção de consulta CNPJ atrasada.

## Finalização

- [ ] Revisão independente de todo o diff, conforme executing-plans; corrigir bloqueadores.
- [x] Lint, tipos e build do commit.
- [ ] Inspeção em 1440, 390 e 320px, sem mutações reais.
- [ ] Sincronizar origin/main, publicar imagem CI com rollback e confirmar saúde.
