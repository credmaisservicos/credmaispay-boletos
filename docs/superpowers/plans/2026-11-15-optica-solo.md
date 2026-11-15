# Ã“tica Solo: SimplificaÃ§Ã£o e Fluxo de Pedido

> **For the agent:** Execute este plano inline, tarefa por tarefa. Preserve o fluxo financeiro existente.

**Goal:** Deixar a experiÃªncia inicial do CredMaisPay focada em Ã³ticas com uma Ãºnica pessoa responsÃ¡vel, sem coletar receita Ã³ptica, e acompanhar pedido atÃ© laboratÃ³rio, retirada e pÃ³s-venda.

**Architecture:** Reutilizar catÃ¡logo, proposta, eventos de pÃ³s-venda e navegaÃ§Ã£o existentes. Restringir a interface de novas lojas e produtos ao segmento Ã³tica, remover entradas de equipe solo e bloquear novas receitas Ã³pticas no servidor; manter arquivos histÃ³ricos sem exibi-los no fluxo de crÃ©dito nem apagÃ¡-los automaticamente.

**Tech Stack:** Next.js 16.4, React 19, TypeScript, Supabase/Postgres, Server Actions e migrations SQL.

**Spec:** DireÃ§Ã£o aprovada pelo usuÃ¡rio em 2026-11-15: no inÃ­cio serÃ£o atendidas apenas Ã³ticas; a loja terÃ¡ uma pessoa dona; nÃ£o haverÃ¡ atribuiÃ§Ã£o de tarefas a outros usuÃ¡rios; pedidos Ã³pticos precisam de acompanhamento; receita Ã³ptica nÃ£o deve integrar a anÃ¡lise de crÃ©dito.

## Global Constraints

- Loja e operador continuam separados; as permissÃµes sÃ£o validadas no servidor e no banco.
- Restringir a Ã³tica novas entradas e a experiÃªncia, sem apagar lojas legadas ou seus dados.
- NÃ£o incluir grau, receita, medidas Ã³pticas ou imagem clÃ­nica nos dados financeiros.
- NÃ£o alterar contrato, parcelas, decisÃ£o de crÃ©dito, emissÃ£o, baixa ou repasse.
- Aplicar migration em produÃ§Ã£o somente com backup e no projeto `crediario` autorizado.
- Validar lint, tipos e build; nÃ£o executar nem adicionar testes nesta tarefa.

## Review Focus

- Endpoint de upload rejeita receita mesmo se o cliente adulterar a requisiÃ§Ã£o.
- Registros histÃ³ricos de receita nÃ£o quebram consultas existentes nem sÃ£o apagados.
- Status de laboratÃ³rio e retirada aparecem com o mesmo significado para loja, operador e cliente.
- Status de pÃ³s-venda nÃ£o modifica dÃ­vida, estoque ou pagamento.
- Recursos de equipe e ranking somem da interface da loja solo sem afetar tarefas do operador.

---

### Task 1: ExperiÃªncia de Ã³tica com uma dona

**Files:** `src/components/app-shell.tsx`, `src/components/store-registration-form.tsx`, servidor de cadastro de loja, `src/app/loja/produtos/product-form.tsx`, `src/app/actions/products.ts`.

- [x] Remover a seleÃ§Ã£o de outros segmentos nas novas inscriÃ§Ãµes e validar `otica` tambÃ©m no servidor.
- [x] Restringir novos produtos ao nicho Ã³ptica e categorias Ã³pticas; rejeitar outros nichos na Server Action.
- [x] Ocultar navegaÃ§Ã£o de equipe, mural e desempenho por vendedor para a conta solo; manter os fluxos do operador intactos.
- [x] Reunir ajuda, tutorial e treinamento sob uma Ãºnica entrada de ajuda sem apagar conteÃºdo existente.

### Task 2: Retirar receitas Ã³pticas do fluxo financeiro

**Files:** `src/app/loja/solicitacoes/nova/page.tsx`, `src/components/application-form.tsx`, `src/app/actions/applications.ts`, `src/app/loja/solicitacoes/[id]/page.tsx`, `src/lib/ui/labels.ts`, `src/lib/ai/document-precheck.ts`, `src/app/api/cron/analise-ia/route.ts`, nova migration.

- [x] Remover o upload opcional e todas as contagens/labels de receita Ã³ptica da proposta.
- [x] Rejeitar `document_type=prescription` no servidor e impedir novas inserÃ§Ãµes no banco, mantendo registros antigos intactos.
- [x] NÃ£o listar documentos histÃ³ricos do tipo receita nas telas de anÃ¡lise e nÃ£o os enviar a IA/OCR.

### Task 3: Acompanhar fabricaÃ§Ã£o e retirada

**Files:** `src/lib/store-modules.ts`, `src/app/actions/store-modules.ts`, `src/components/store-draft-forms.tsx`, pÃ¡ginas loja/operador/cliente de pÃ³s-venda e agenda, nova migration.

- [x] Acrescentar eventos `sent_to_lab`, `ready_for_pickup` e `picked_up` ao histÃ³rico Ã³ptico existente.
- [x] Mostrar rÃ³tulos consistentes e prÃ³ximos passos na loja; habilitar a visibilidade de acompanhamento para operador e cliente sem expor notas internas.
- [x] Incluir pedidos em laboratÃ³rio e prontos para retirada nas prÃ³ximas aÃ§Ãµes da loja.
- [x] Preservar a natureza informativa dos eventos: sem alteraÃ§Ã£o de cobranÃ§a, estoque, contrato ou repasse.

### Task 4: Documentar e validar

**Files:** `PRODUCT.md`, migrations, tipos Supabase gerados.

- [x] Registrar o escopo inicial exclusivo de Ã³ticas e a polÃ­tica de nÃ£o coletar receita Ã³ptica.
- [x] Rodar `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd build` e `git diff --check`.
- [ ] Publicar a migration com backup prÃ©vio, imagem do mesmo commit, tag de rollback e checagem de saÃºde dos hosts.
