# Agenda, histórico, resultados e CSV

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans ou subagent-driven-development nos escopos abaixo.

**Goal:** Entregar as quatro melhorias autorizadas: agenda unificada da loja, histórico público do cliente, resultados da equipe externa e exportação dos módulos novos.

**Architecture:** Reutilizar tabelas, sessão nativa e RPCs existentes. Três consultas novas agregam fontes autorizadas; a exportação usa uma RPC `security invoker` e as mesmas consultas dos painéis, em uma única transação de leitura. Quatro consultas foram extraídas para helpers privados: as APIs das telas preservam os tamanhos 20/25 e a exportação faz uma leitura limitada a 5.001 para verificar o teto. Menus e exportações são integrados pela raiz; cada painel tem arquivos e migration próprios.

**Tech Stack:** Next.js 16.4, React 19, TypeScript e PostgreSQL/Supabase, sem dependências novas.

**Spec:** Quatro frentes listadas nesta conversa e autorizadas por “faça”; limites em `PRODUCT.md` e `AGENTS.md`.

## Global Constraints

- Sem WSL, Docker local, VMs, emuladores ou build local/VPS. Build apenas no GitHub Actions.
- Preservar alterações locais anteriores e todo QA cuja exclusão aguarda autorização.
- Nenhuma emissão, cobrança, pagamento, repasse ou decisão automática; Asaas continua desativado.
- CPF do cliente somente da sessão nativa. Linha do tempo exclui notas internas e dados de terceiros.
- Toda RPC verifica acesso; CSV não usa chave secreta, não amplia a carteira e não retorna download parcial como completo.
- Datas de Brasília; dinheiro em centavos; entidades distintas antes de somar ou contar.
- Publicação automática já autorizada: backup, migrations em transação única, CI do mesmo commit, rollback e saúde.

## Review Focus

- Loja B, caixa, vendedor de outra carteira e equipe após transferência não recebem registros alheios.
- Cliente não recebe motivos internos, notas, anexos privados ou eventos de outro CPF.
- Registros antigos aparecem além de 200; ausência de data não vira atraso fictício.
- Metas zero e excedidas não causam divisão por zero nem percentual enganoso; vendas canceladas e rascunhos não contam como resultado real.
- CSV preserva os filtros, as populações e valores da tela; protege fórmulas e recusa mais de 5.000 linhas explicitamente.

## Referência visual

Produto existente: `capp-card`, `capp-form`, `detail-card`, formulários nativos, paginação existente e seletores largos no celular. Refero indisponível nesta sessão (`NO_SUBSCRIPTION`); nenhum redesenho. A imagem de seletor enviada pelo usuário é a referência para espaço de seta e texto legível.

### Task 1: Agenda da loja

**Files:** migration137, `tests/db/store-agenda.sql`, `src/app/loja/agenda/page.tsx`, `src/lib/store/agenda.mjs`.

**Interface:** `store_agenda_page(integer,text,text,text)` retorna `{items,count}`; filtros `busca`, `tipo`, `periodo`, `pagina`; tipos `quotation_contact`, `quotation_expiry`, `interest`, `aftersale`; períodos `open`, `overdue`, `today`, `upcoming`, `undated`.

- [x] Fixture RED/GREEN em rollback: multiloja, carteira, caixa, mais de 200, hoje e sem data.
- [x] Página DB25, links nativos, sem nova conclusão, cron ou gravação.

### Task 2: Linha do tempo do cliente

**Files:** migration138, `tests/db/customer-timeline.sql`, `src/app/cliente/(app)/historico/page.tsx`, helper e teste focal.

**Interface:** `customer_timeline_page(text,integer,text)` VOLATILE; `{items,count}`, tipos `interesse`, `atendimento`, `renegociacao`, `pos_venda` ou todos. A sessão atualiza `last_seen_at`.

- [x] Fixture RED/GREEN: tokens inválidos/expirados/alheios, mensagem pública, ordem estável e eventos antigos sem duplicação.
- [x] Timeline com links gerais quando o destino não oferece foco autorizado; não prometer abertura de item ausente.

### Task 3: Metas e resultados da rua

**Files:** migration139, `tests/db/field-goal-results.sql`, `src/app/rua/metas/page.tsx` e helper de progresso.

**Interface:** `field_goal_results(date)` retorna `{month,items}` com metas e realizados existentes, `proposals`, `sales`, `sales_cents`. Propostas distintas sem rascunho; vendas distintas não canceladas; dados mensais independentes, sem taxa de conversão entre populações distintas.

- [x] Fixture RED/GREEN: mês Brasília, cancelamento, vínculos repetidos, transferência, meta zero e excedida.
- [x] Preservar formulário de metas autorizado e esclarecer a diferença entre fichas convertidas e quantidade de vendas.

### Task 4: CSV e integração

**Files:** migration140, `tests/db/module-exports.sql`, helper/rotas exportar-modulos nos três painéis, botões e menus existentes.

**Interface:** `module_export(text,jsonb)` retorna `{rows,count}` para módulos allowlist, com limite de 5.000 linhas e falha explícita acima disso. Mesmas RPCs e filtros da tela; consultas diretas permanecem sob RLS. CSV UTF-8 com BOM, separador ponto e vírgula, sem cache e proteção contra fórmulas.

- [x] Testes primeiro: autorização antes da consulta, whitelist de colunas, filtros, mais de uma página, CSV e limite sem truncamento.
- [x] Exportar custos, prospecção, funil, orçamentos, interesses, compras do pós-venda, agenda, oportunidades e metas da rua.
- [x] Integrar menu da agenda e histórico do cliente; exportações ficam ao lado de cada lista.

**Correções comprovadas:** resolução nativa pelo operador retira o pós-venda da agenda; o teste de 5.000 linhas passou após remover a repetição da consulta por página. Nenhuma fixture persiste dados.

### Task 5: Verificação e publicação

- [ ] Banco: backup e fixtures revertidas; testes Node completos, lint, tipos e revisão independente.
- [ ] Sincronizar Git, commit apenas do escopo e build CI. Backup fresco e aplicação das migrations do commit exato.
- [ ] Publicar artefato com rollback, verificar saúde, telas/CSV por sessão nativa e fechar abas de QA.
