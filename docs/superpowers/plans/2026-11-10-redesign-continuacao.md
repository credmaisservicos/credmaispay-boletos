# Redesign preto e branco e revisão dos painéis: continuação

Estado em 10/11/2026 e lista do que falta, para quem continuar o trabalho (Codex ou Claude). Leia `AGENTS.md` e `PRODUCT.md` antes de editar.

## O que foi entregue

### Identidade visual
- Direção aprovada pelo cliente: base branca; preto para ações, item ativo e "hoje"; áreas separadas por linhas finas, sem cartões; botões em pílula; fonte Geist. O mockup de referência ficava em `.superpowers/brainstorm/` (local, fora do Git): `identidade-mono.html`.
- A camada visual está em `src/styles/mono.css`, carregada por último em `src/app/layout.tsx`. Ela sobrepõe `globals.css`, `loja-mobile.css` e os CSS de rota. Mudanças visuais novas entram nesse arquivo, usando os tokens (`--ink`, `--muted`, `--line`, `--surface`, `--surface-soft`, `--brand`, `--on-brand`, `--bad`).
- Os azuis antigos de `globals.css`, `cliente-home.css` e `loja-mobile.css` foram convertidos para cinzas. O tema escuro inverte `--brand`/`--on-brand`. O alto contraste ficou como estava.
- Indicador "pede atenção" (`Metric accent`) usa régua, ponto e valor em vermelho. O primeiro indicador dos painéis da loja e do operador é o bloco preto.
- Marca: `BrandMark` em `src/components/app-shell.tsx` (o "C+" monocromático com o texto cred**mais**pay). E-mails, carnê impresso e cartazes continuam com as cores originais.

### Gráficos
- `src/components/charts.tsx`: `Spark` (minigráfico em `Metric trend`), `LineChart`, `RingChart`, `FunnelChart` e `RankBars`. São renderizados no servidor, com animação de entrada (respeitam `prefers-reduced-motion`) e dica ao passar o mouse e ao focar pelo teclado (`data-tip`).
- `MonthBars` ganhou `currentKey` para destacar o mês atual.
- O modo demonstração tem dados fictícios para os gráficos em `src/lib/preview/rpc.ts`. Esses dados não afetam a produção.

### Organização
- Os títulos das páginas seguem o rótulo da aba no menu, e o rótulo acima do título é o grupo do menu.
- A barra do topo mostra o módulo aberto.
- Filtros extras abrem numa gaveta com rótulos. Listas longas são paginadas em memória (50 por página).
- Atalhos na ficha da loja e na ficha da solicitação. Tabelas ordenáveis no painel, em Saúde das lojas e em Indicadores.
- App do cliente: "Voltar para Conta" e "Renegociar" levando à negociação. Equipe de rua: menu no layout.

### Correções com impacto em segurança ou dados
- Exportação de vencidas (CPF, telefone e e-mail) restrita ao financeiro e ao administrador.
- `completeSale`, `cancelApplication`, código de verificação, aceite no balcão e entrega exigem o perfil `vender` da loja.
- Loja bloqueada: não entra mais em loop de redirecionamento para perfis sem `financeiro`.
- Fatura em aberto da loja, restrições de CPF (ativas e retiradas lidas separadamente), ajuste de saldo sem loja pré-selecionada.
- A validação da comissão da equipe de rua roda antes de gravar.
- Agenda da rua não apaga mais o retorno. Anexo do cliente aceito em qualquer assunto.

## Pendências

### Precisam de migration (aprovação do cliente; backup e `psql -v ON_ERROR_STOP=1 --single-transaction`)
- `operator_insights.by_store` sem id da loja: impede o link de "Por loja" em Indicadores.
- `store_team_performance` não filtra membros ativos.
- Paginação no banco de `operator_reconciliation` e totais de repasse por filtro.
- RPC em lote de `store_billing_block` (hoje uma chamada por loja na lista de lojas).
- Telefone em `store_agenda_page`, para os botões Ligar e WhatsApp na agenda da loja.
- `has_boleto_charge` em `customer_overview`, para esconder o Pix quando já existe boleto.
- Tabela de "cadastros parecidos revisados".
- `field_log_contact` grava `return_on = p_return`; a tela agora pré-preenche a data, mas convém o banco manter a data atual quando vier nula.

### Front-end sem migration
- Filtro por tipo nas notificações: mudar `src/components/notification-list.tsx`, usado pela loja e pelo operador.
- Link "Abrir cliente" na lista de consultas da loja: está em `src/components/bureau/history.tsx`; o detalhe já tem.
- Busca do pós-venda da loja também pelo nome do cliente.
- Um único seletor de período nos relatórios do operador. Hoje há quatro: painel 30/90/365 dias, financeiro 3/6/12/24 meses, saúde 30/90 e indicadores 7/30/90.
- Unificar a paginação, que hoje tem cinco implementações, em `ListPagination`.
- Unificar os nomes dos parâmetros de filtro: `filtro`/`status`/`estado`/`tipo` e `q`/`busca`.
- Esconder o Pix no app quando há boleto (depende da migration acima) e Pix de parcela de acordo em `/c/[token]`.
- Formulários que perdem o texto digitado no erro (orçamento, pós-venda, chamado, mural, convite, oportunidades, metas): converter para `useActionState`, como `profile-form.tsx`.
- "Aprovadas hoje" na home da loja: a lista não tem filtro "aprovadas hoje" e o link abre todas as aprovadas.
- Ordenação crescente e decrescente nas tabelas ordenáveis; hoje só decrescente.

### Verificar em produção
- App do cliente (`/cliente`), que não abre no modo demonstração: conferir visual, carnê em casas, "Voltar para Conta" e o detalhe da compra.
- Filtros novos contra o banco real: avaliações (`.or` por nota), consultas (`.match` por loja e origem), equipe, LGPD por CPF e ordenação do painel.
- Tema escuro e celular nas páginas que não foram vistas (só uma amostra foi conferida).

## Como trabalhar
- `pnpm.cmd dev` sem `.env.local` abre o modo demonstração com dados fictícios em http://localhost:3000.
- Antes de concluir: `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test`, `pnpm.cmd build`.
- Revisão independente para mudanças em ações, rotas, permissões ou dinheiro.
- Publicação: ver `AGENTS.md` (Actions gera a imagem; no VPS, artefato do mesmo commit, tag de rollback e `docker compose up -d --no-build`).
